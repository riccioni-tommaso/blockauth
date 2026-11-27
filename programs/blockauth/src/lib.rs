use anchor_lang::prelude::*;

declare_id!("FWyDbPyWS2DyGzJhkyqK8aqDBmYsE4PwqBRQksEpMgCN");

pub const SCOPE_X402_PAY: u32 = 1 << 0;
pub const SCOPE_POLLAR_PAY: u32 = 1 << 1;
pub const SCOPE_MCP_READ: u32 = 1 << 2;
pub const SCOPE_MCP_WRITE: u32 = 1 << 3;

pub const MAX_SLOT_DRIFT: u64 = 150; // ~60 secondi su Solana
pub const SECONDS_PER_DAY: i64 = 86_400;

#[program]
pub mod blockauth {
    use super::*;

    pub fn register_agent(
        ctx: Context<RegisterAgent>,
        agent_label: String,
        guardian: Pubkey,
        max_per_tx: u64,
        daily_limit: u64,
        allowed_scopes: u32,
    ) -> Result<()> {
        require!(agent_label.len() <= 32, BlockAuthError::LabelTooLong);
        require!(daily_limit >= max_per_tx, BlockAuthError::InvalidSpendLimits);

        let clock = Clock::get()?;
        let policy_key = ctx.accounts.policy.key();
        let policy = &mut ctx.accounts.policy;

        policy.owner = ctx.accounts.owner.key();
        policy.agent = ctx.accounts.agent.key();
        policy.guardian = guardian;
        policy.agent_label = agent_label;
        policy.is_active = true;
        policy.circuit_broken = false;
        policy.max_per_tx = max_per_tx;
        policy.daily_limit = daily_limit;
        policy.spent_today = 0;
        policy.window_start = clock.unix_timestamp;
        policy.allowed_scopes = allowed_scopes;
        policy.tx_count = 0;
        policy.last_verified_slot = clock.slot;
        policy.last_action_hash = [0u8; 32];
        policy.bump = ctx.bumps.policy;

        emit!(PolicyRegistered {
            policy: policy_key,
            owner: policy.owner,
            agent: policy.agent,
            guardian: policy.guardian,
            max_per_tx,
            daily_limit,
            allowed_scopes,
            slot: clock.slot,
        });

        Ok(())
    }

    pub fn update_policy(
        ctx: Context<OwnerAction>,
        max_per_tx: u64,
        daily_limit: u64,
        allowed_scopes: u32,
        is_active: bool,
        reset_circuit_breaker: bool,
    ) -> Result<()> {
        require!(daily_limit >= max_per_tx, BlockAuthError::InvalidSpendLimits);

        let clock = Clock::get()?;
        let policy_key = ctx.accounts.policy.key();
        let policy = &mut ctx.accounts.policy;

        policy.max_per_tx = max_per_tx;
        policy.daily_limit = daily_limit;
        policy.allowed_scopes = allowed_scopes;

        if reset_circuit_breaker {
            policy.circuit_broken = false;
        }
        if is_active {
            require!(!policy.circuit_broken, BlockAuthError::CircuitBreakerActive);
        }
        policy.is_active = is_active;

        emit!(PolicyUpdated {
            policy: policy_key,
            owner: policy.owner,
            agent: policy.agent,
            max_per_tx,
            daily_limit,
            allowed_scopes,
            is_active: policy.is_active,
            circuit_broken: policy.circuit_broken,
            slot: clock.slot,
        });

        Ok(())
    }

    pub fn kill_agent(ctx: Context<OwnerAction>) -> Result<()> {
        let clock = Clock::get()?;
        let policy_key = ctx.accounts.policy.key();
        let policy = &mut ctx.accounts.policy;

        policy.is_active = false;

        emit!(AgentKilled {
            policy: policy_key,
            owner: policy.owner,
            agent: policy.agent,
            slot: clock.slot,
            timestamp: clock.unix_timestamp,
        });

        Ok(())
    }

    pub fn trigger_circuit_breaker(
        ctx: Context<GuardianAction>,
        reason_code: u8,
    ) -> Result<()> {
        let clock = Clock::get()?;
        let policy_key = ctx.accounts.policy.key();
        let policy = &mut ctx.accounts.policy;

        policy.is_active = false;
        policy.circuit_broken = true;

        emit!(CircuitBreakerTripped {
            policy: policy_key,
            agent: policy.agent,
            triggered_by: ctx.accounts.authority.key(),
            reason_code,
            slot: clock.slot,
            timestamp: clock.unix_timestamp,
        });

        Ok(())
    }

    pub fn record_authorized_spend(
        ctx: Context<SpendAction>,
        amount: u64,
        required_scope: u32,
        submitted_slot: u64,
        expected_nonce: u64,
        action_hash: [u8; 32],
    ) -> Result<()> {
        let clock = Clock::get()?;
        let policy_key = ctx.accounts.policy.key();
        let policy = &mut ctx.accounts.policy;

        require!(policy.is_active, BlockAuthError::AgentInactive);
        require!(!policy.circuit_broken, BlockAuthError::CircuitBreakerActive);
        require!(
            required_scope != 0 && (policy.allowed_scopes & required_scope) == required_scope,
            BlockAuthError::ScopeNotAllowed
        );
        require!(expected_nonce == policy.tx_count, BlockAuthError::InvalidNonce);
        require!(
            submitted_slot <= clock.slot
                && clock.slot.saturating_sub(submitted_slot) <= MAX_SLOT_DRIFT,
            BlockAuthError::StaleSlot
        );

        // Reset automatico finestra 24h
        if clock.unix_timestamp.saturating_sub(policy.window_start) >= SECONDS_PER_DAY {
            policy.spent_today = 0;
            policy.window_start = clock.unix_timestamp;
        }

        require!(amount <= policy.max_per_tx, BlockAuthError::ExceedsPerTxLimit);

        let new_spent = policy
            .spent_today
            .checked_add(amount)
            .ok_or(BlockAuthError::MathOverflow)?;
        require!(new_spent <= policy.daily_limit, BlockAuthError::ExceedsDailyLimit);

        policy.spent_today = new_spent;
        policy.tx_count = policy
            .tx_count
            .checked_add(1)
            .ok_or(BlockAuthError::MathOverflow)?;
        policy.last_verified_slot = clock.slot;
        policy.last_action_hash = action_hash;

        emit!(SpendAuthorized {
            policy: policy_key,
            agent: policy.agent,
            amount,
            scope: required_scope,
            spent_today: policy.spent_today,
            tx_count: policy.tx_count,
            slot: clock.slot,
            action_hash,
        });

        Ok(())
    }
}

#[derive(Accounts)]
pub struct RegisterAgent<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    /// CHECK: Public key dell'agente AI associato a questa policy PDA
    pub agent: UncheckedAccount<'info>,
    #[account(
        init,
        payer = owner,
        space = 8 + AgentPolicy::INIT_SPACE,
        seeds = [b"agent_policy", owner.key().as_ref(), agent.key().as_ref()],
        bump
    )]
    pub policy: Account<'info, AgentPolicy>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OwnerAction<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [b"agent_policy", owner.key().as_ref(), policy.agent.as_ref()],
        bump = policy.bump,
        has_one = owner @ BlockAuthError::Unauthorized
    )]
    pub policy: Account<'info, AgentPolicy>,
}

#[derive(Accounts)]
pub struct GuardianAction<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut,
        seeds = [b"agent_policy", policy.owner.as_ref(), policy.agent.as_ref()],
        bump = policy.bump,
        constraint = authority.key() == policy.owner || authority.key() == policy.guardian @ BlockAuthError::Unauthorized
    )]
    pub policy: Account<'info, AgentPolicy>,
}

#[derive(Accounts)]
pub struct SpendAction<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut,
        seeds = [b"agent_policy", policy.owner.as_ref(), policy.agent.as_ref()],
        bump = policy.bump,
        constraint = authority.key() == policy.agent
            || authority.key() == policy.guardian
            || authority.key() == policy.owner @ BlockAuthError::Unauthorized
    )]
    pub policy: Account<'info, AgentPolicy>,
}

#[account]
#[derive(InitSpace)]
pub struct AgentPolicy {
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub guardian: Pubkey,
    #[max_len(32)]
    pub agent_label: String,
    pub is_active: bool,
    pub circuit_broken: bool,
    pub max_per_tx: u64,
    pub daily_limit: u64,
    pub spent_today: u64,
    pub window_start: i64,
    pub allowed_scopes: u32,
    pub tx_count: u64,
    pub last_verified_slot: u64,
    pub last_action_hash: [u8; 32],
    pub bump: u8,
}

#[event]
pub struct PolicyRegistered {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub guardian: Pubkey,
    pub max_per_tx: u64,
    pub daily_limit: u64,
    pub allowed_scopes: u32,
    pub slot: u64,
}

#[event]
pub struct PolicyUpdated {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub max_per_tx: u64,
    pub daily_limit: u64,
    pub allowed_scopes: u32,
    pub is_active: bool,
    pub circuit_broken: bool,
    pub slot: u64,
}

#[event]
pub struct AgentKilled {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub slot: u64,
    pub timestamp: i64,
}

#[event]
pub struct CircuitBreakerTripped {
    pub policy: Pubkey,
    pub agent: Pubkey,
    pub triggered_by: Pubkey,
    pub reason_code: u8,
    pub slot: u64,
    pub timestamp: i64,
}

#[event]
pub struct SpendAuthorized {
    pub policy: Pubkey,
    pub agent: Pubkey,
    pub amount: u64,
    pub scope: u32,
    pub spent_today: u64,
    pub tx_count: u64,
    pub slot: u64,
    pub action_hash: [u8; 32],
}

#[error_code]
pub enum BlockAuthError {
    #[msg("Unauthorized signer for this agent policy.")]
    Unauthorized,
    #[msg("Agent label exceeds 32 bytes.")]
    LabelTooLong,
    #[msg("Daily limit must be greater than or equal to max per-tx limit.")]
    InvalidSpendLimits,
    #[msg("Agent policy is inactive or killed.")]
    AgentInactive,
    #[msg("Circuit breaker is active; owner reset required.")]
    CircuitBreakerActive,
    #[msg("Requested scope is not permitted by this policy.")]
    ScopeNotAllowed,
    #[msg("Replay detected: unexpected transaction nonce.")]
    InvalidNonce,
    #[msg("Stale or invalid slot anchor.")]
    StaleSlot,
    #[msg("Amount exceeds per-transaction spend cap.")]
    ExceedsPerTxLimit,
    #[msg("Amount exceeds 24h daily spend cap.")]
    ExceedsDailyLimit,
    #[msg("Arithmetic overflow while updating spend counters.")]
    MathOverflow,
}
