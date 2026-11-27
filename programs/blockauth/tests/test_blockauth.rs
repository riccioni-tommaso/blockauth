use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

struct TestEnv {
    svm: LiteSVM,
    program_id: Pubkey,
    owner: Keypair,
    agent: Keypair,
    guardian: Keypair,
    attacker: Keypair,
    policy_pda: Pubkey,
}

impl TestEnv {
    fn new() -> Self {
        let program_id = blockauth::id();
        let owner = Keypair::new();
        let agent = Keypair::new();
        let guardian = Keypair::new();
        let attacker = Keypair::new();

        let (policy_pda, _) = Pubkey::find_program_address(
            &[b"agent_policy", owner.pubkey().as_ref(), agent.pubkey().as_ref()],
            &program_id,
        );

        let mut svm = LiteSVM::new();
        let bytes = include_bytes!(concat!(
            env!("CARGO_TARGET_TMPDIR"),
            "/../deploy/blockauth.so"
        ));
        svm.add_program(program_id, bytes).unwrap();
        svm.warp_to_slot(200);

        for kp in [&owner, &agent, &guardian, &attacker] {
            svm.airdrop(&kp.pubkey(), 2_000_000_000).unwrap();
        }

        Self {
            svm,
            program_id,
            owner,
            agent,
            guardian,
            attacker,
            policy_pda,
        }
    }

    fn send(&mut self, ix: Instruction, payer: &Keypair) -> Result<(), String> {
        self.svm.expire_blockhash();
        let blockhash = self.svm.latest_blockhash();
        let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &blockhash);
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[payer]).unwrap();
        self.svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?}", e))
    }

    fn register(&mut self, max_per_tx: u64, daily_limit: u64, scopes: u32) {
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &blockauth::instruction::RegisterAgent {
                agent_label: "treasury-bot-01".to_string(),
                guardian: self.guardian.pubkey(),
                max_per_tx,
                daily_limit,
                allowed_scopes: scopes,
            }
            .data(),
            blockauth::accounts::RegisterAgent {
                owner: self.owner.pubkey(),
                agent: self.agent.pubkey(),
                policy: self.policy_pda,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        let owner = self.owner.insecure_clone(); self.send(ix, &owner).expect("register_agent should succeed");
    }

    fn spend(
        &mut self,
        signer: &Keypair,
        amount: u64,
        scope: u32,
        slot: u64,
        nonce: u64,
        hash_byte: u8,
    ) -> Result<(), String> {
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &blockauth::instruction::RecordAuthorizedSpend {
                amount,
                required_scope: scope,
                submitted_slot: slot,
                expected_nonce: nonce,
                action_hash: [hash_byte; 32],
            }
            .data(),
            blockauth::accounts::SpendAction {
                authority: signer.pubkey(),
                policy: self.policy_pda,
            }
            .to_account_metas(None),
        );
        self.send(ix, signer)
    }

    fn fetch_policy(&self) -> blockauth::AgentPolicy {
        let acc = self.svm.get_account(&self.policy_pda).unwrap();
        let mut data: &[u8] = &acc.data;
        blockauth::AgentPolicy::try_deserialize(&mut data).unwrap()
    }
}

#[test]
fn test_1_register_and_authorized_spend() {
    let mut env = TestEnv::new();
    let scopes = blockauth::SCOPE_X402_PAY | blockauth::SCOPE_POLLAR_PAY;
    env.register(5_000_000, 10_000_000, scopes);

    let initial = env.fetch_policy();
    assert!(initial.is_active);
    assert!(!initial.circuit_broken);
    assert_eq!(initial.tx_count, 0);
    assert_eq!(initial.spent_today, 0);

    let agent = env.agent.insecure_clone();
    env.spend(&agent, 4_000_000, blockauth::SCOPE_X402_PAY, 200, 0, 0xAA)
        .expect("authorized spend should pass");

    let updated = env.fetch_policy();
    assert_eq!(updated.spent_today, 4_000_000);
    assert_eq!(updated.tx_count, 1);
    assert_eq!(updated.last_verified_slot, 200);
    assert_eq!(updated.last_action_hash, [0xAA; 32]);
}

#[test]
fn test_2_rejects_exceeds_per_tx_and_daily_limit() {
    let mut env = TestEnv::new();
    env.register(5_000_000, 10_000_000, blockauth::SCOPE_X402_PAY);
    let agent = env.agent.insecure_clone();

    // Supera max_per_tx (6 USDC > 5 USDC)
    let over_tx = env.spend(&agent, 6_000_000, blockauth::SCOPE_X402_PAY, 200, 0, 1);
    assert!(over_tx.is_err(), "spend above max_per_tx must fail");

    // Due spese valide da 4 USDC = 8 USDC totali
    env.spend(&agent, 4_000_000, blockauth::SCOPE_X402_PAY, 200, 0, 2).unwrap();
    env.spend(&agent, 4_000_000, blockauth::SCOPE_X402_PAY, 200, 1, 3).unwrap();

    // Terza spesa da 3 USDC -> 11 USDC > daily_limit (10 USDC)
    let over_daily = env.spend(&agent, 3_000_000, blockauth::SCOPE_X402_PAY, 200, 2, 4);
    assert!(over_daily.is_err(), "spend above daily_limit must fail");
    assert_eq!(env.fetch_policy().spent_today, 8_000_000);
}

#[test]
fn test_3_rejects_unauthorized_scope() {
    let mut env = TestEnv::new();
    env.register(5_000_000, 10_000_000, blockauth::SCOPE_X402_PAY);
    let agent = env.agent.insecure_clone();

    let res = env.spend(&agent, 1_000_000, blockauth::SCOPE_MCP_WRITE, 200, 0, 9);
    assert!(res.is_err(), "disallowed scope must fail");
}

#[test]
fn test_4_rejects_replay_nonce_and_stale_slot() {
    let mut env = TestEnv::new();
    env.register(5_000_000, 10_000_000, blockauth::SCOPE_X402_PAY);
    let agent = env.agent.insecure_clone();

    env.spend(&agent, 1_000_000, blockauth::SCOPE_X402_PAY, 200, 0, 1).unwrap();

    // Replay dello stesso nonce 0
    let replay = env.spend(&agent, 1_000_000, blockauth::SCOPE_X402_PAY, 200, 0, 2);
    assert!(replay.is_err(), "replayed nonce must fail");

    // Slot troppo vecchio (200 - 10 = 190 > MAX_SLOT_DRIFT 150)
    let stale = env.spend(&agent, 1_000_000, blockauth::SCOPE_X402_PAY, 10, 1, 3);
    assert!(stale.is_err(), "stale slot must fail");

    // Slot futuro (250 > 200)
    let future = env.spend(&agent, 1_000_000, blockauth::SCOPE_X402_PAY, 250, 1, 4);
    assert!(future.is_err(), "future slot must fail");
}

#[test]
fn test_5_owner_kill_switch_blocks_immediately() {
    let mut env = TestEnv::new();
    env.register(5_000_000, 10_000_000, blockauth::SCOPE_X402_PAY);

    // Un attaccante non può attivare il kill-switch
    let bad_kill_ix = Instruction::new_with_bytes(
        env.program_id,
        &blockauth::instruction::KillAgent {}.data(),
        blockauth::accounts::OwnerAction {
            owner: env.attacker.pubkey(),
            policy: env.policy_pda,
        }
        .to_account_metas(None),
    );
    let attacker = env.attacker.insecure_clone();
    assert!(env.send(bad_kill_ix, &attacker).is_err());

    // L'owner attiva il kill-switch
    let kill_ix = Instruction::new_with_bytes(
        env.program_id,
        &blockauth::instruction::KillAgent {}.data(),
        blockauth::accounts::OwnerAction {
            owner: env.owner.pubkey(),
            policy: env.policy_pda,
        }
        .to_account_metas(None),
    );
    let owner = env.owner.insecure_clone();
    env.send(kill_ix, &owner).expect("owner kill_agent must succeed");
    assert!(!env.fetch_policy().is_active);

    // Qualsiasi spesa successiva viene bloccata
    let agent = env.agent.insecure_clone();
    let blocked = env.spend(&agent, 100_000, blockauth::SCOPE_X402_PAY, 200, 0, 5);
    assert!(blocked.is_err(), "killed agent must not spend");
}

#[test]
fn test_6_guardian_circuit_breaker_and_owner_reset() {
    let mut env = TestEnv::new();
    let scopes = blockauth::SCOPE_X402_PAY | blockauth::SCOPE_POLLAR_PAY;
    env.register(5_000_000, 10_000_000, scopes);

    // Il Guardian scatta il circuit breaker (es. reason_code 1 = prompt injection)
    let trip_ix = Instruction::new_with_bytes(
        env.program_id,
        &blockauth::instruction::TriggerCircuitBreaker { reason_code: 1 }.data(),
        blockauth::accounts::GuardianAction {
            authority: env.guardian.pubkey(),
            policy: env.policy_pda,
        }
        .to_account_metas(None),
    );
    let guardian = env.guardian.insecure_clone();
    env.send(trip_ix, &guardian).expect("guardian trip must succeed");

    let tripped = env.fetch_policy();
    assert!(!tripped.is_active);
    assert!(tripped.circuit_broken);

    // L'agente è bloccato
    let agent = env.agent.insecure_clone();
    assert!(env.spend(&agent, 100_000, blockauth::SCOPE_POLLAR_PAY, 200, 0, 6).is_err());

    // L'owner non può riattivare senza reset esplicito del circuit breaker
    let owner = env.owner.insecure_clone();
    let fail_reenable = Instruction::new_with_bytes(
        env.program_id,
        &blockauth::instruction::UpdatePolicy {
            max_per_tx: 5_000_000,
            daily_limit: 10_000_000,
            allowed_scopes: scopes,
            is_active: true,
            reset_circuit_breaker: false,
        }
        .data(),
        blockauth::accounts::OwnerAction {
            owner: env.owner.pubkey(),
            policy: env.policy_pda,
        }
        .to_account_metas(None),
    );
    assert!(env.send(fail_reenable, &owner).is_err());

    // Reset esplicito dell'owner -> agente operativo di nuovo
    let reset_ix = Instruction::new_with_bytes(
        env.program_id,
        &blockauth::instruction::UpdatePolicy {
            max_per_tx: 5_000_000,
            daily_limit: 10_000_000,
            allowed_scopes: scopes,
            is_active: true,
            reset_circuit_breaker: true,
        }
        .data(),
        blockauth::accounts::OwnerAction {
            owner: env.owner.pubkey(),
            policy: env.policy_pda,
        }
        .to_account_metas(None),
    );
    env.send(reset_ix, &owner).expect("owner reset must succeed");
    assert!(env.fetch_policy().is_active);
    assert!(!env.fetch_policy().circuit_broken);

    env.spend(&agent, 500_000, blockauth::SCOPE_POLLAR_PAY, 200, 0, 7)
        .expect("spend after owner reset must pass");
}

#[test]
fn test_7_rejects_unauthorized_spend_signer() {
    let mut env = TestEnv::new();
    env.register(5_000_000, 10_000_000, blockauth::SCOPE_X402_PAY);

    let attacker = env.attacker.insecure_clone();
    let res = env.spend(&attacker, 100_000, blockauth::SCOPE_X402_PAY, 200, 0, 8);
    assert!(res.is_err(), "random signer must not record spend");
}
