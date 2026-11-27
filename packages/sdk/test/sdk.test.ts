import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@solana/web3.js";
import {
  ALL_SCOPES,
  BLOCKAUTH_PROGRAM_ID,
  SCOPES,
  buildKillAgentIx,
  buildRecordAuthorizedSpendIx,
  buildRegisterAgentIx,
  decodeScopes,
  deriveAgentPolicyPda,
  signAgentRequest,
  verifyAgentSignature,
} from "../src/index.js";

test("PDA derivation is deterministic", () => {
  const owner = Keypair.generate().publicKey;
  const agent = Keypair.generate().publicKey;
  const [pda1, bump1] = deriveAgentPolicyPda(owner, agent);
  const [pda2, bump2] = deriveAgentPolicyPda(owner, agent);
  assert.equal(pda1.toBase58(), pda2.toBase58());
  assert.equal(bump1, bump2);
});

test("Ed25519 sign + verify succeeds and rejects tampered amount/body", () => {
  const owner = Keypair.generate().publicKey;
  const agent = Keypair.generate();
  const body = { asset: "SOL-USD", signal: "alpha" };

  const { headers, actionHash } = signAgentRequest({
    owner,
    agentKeypair: agent,
    method: "POST",
    path: "/api/merchant/x402/signal",
    amount: 500_000n,
    scope: SCOPES.X402_PAY,
    slot: 526925000n,
    nonce: 0n,
    body,
  });

  assert.equal(actionHash.length, 32);

  const okRes = verifyAgentSignature({
    headers,
    method: "POST",
    path: "/api/merchant/x402/signal",
    amount: 500_000n,
    scope: SCOPES.X402_PAY,
    body,
  });
  assert.equal(okRes.ok, true);

  const tamperedAmount = verifyAgentSignature({
    headers,
    method: "POST",
    path: "/api/merchant/x402/signal",
    amount: 9_000_000n,
    scope: SCOPES.X402_PAY,
    body,
  });
  assert.equal(tamperedAmount.ok, false);

  const tamperedBody = verifyAgentSignature({
    headers,
    method: "POST",
    path: "/api/merchant/x402/signal",
    amount: 500_000n,
    scope: SCOPES.X402_PAY,
    body: { asset: "DRAIN-WALLET" },
  });
  assert.equal(tamperedBody.ok, false);
});

test("Instruction builders serialize valid payloads and scopes decode cleanly", () => {
  const owner = Keypair.generate().publicKey;
  const agent = Keypair.generate().publicKey;
  const guardian = Keypair.generate().publicKey;

  const regIx = buildRegisterAgentIx({
    owner,
    agent,
    guardian,
    agentLabel: "treasury-bot-01",
    maxPerTx: 5_000_000n,
    dailyLimit: 20_000_000n,
    allowedScopes: ALL_SCOPES,
  });
  assert.equal(regIx.programId.toBase58(), BLOCKAUTH_PROGRAM_ID.toBase58());
  assert.equal(regIx.keys.length, 4);

  const killIx = buildKillAgentIx({ owner, agent });
  assert.equal(killIx.data.length, 8);

  const spendIx = buildRecordAuthorizedSpendIx({
    authority: guardian,
    owner,
    agent,
    amount: 100_000n,
    requiredScope: SCOPES.X402_PAY,
    submittedSlot: 526925000n,
    expectedNonce: 0n,
    actionHash: new Uint8Array(32).fill(7),
  });
  assert.equal(spendIx.data.length, 8 + 8 + 4 + 8 + 8 + 32);

  assert.deepEqual(decodeScopes(SCOPES.X402_PAY | SCOPES.POLLAR_PAY), [
    "X402_PAY",
    "POLLAR_PAY",
  ]);
});
