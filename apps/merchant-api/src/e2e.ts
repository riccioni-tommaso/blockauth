import assert from "node:assert/strict";
import { SCOPES } from "@blockauth/sdk";

const BASE = `http://localhost:${process.env.MERCHANT_API_PORT || 4000}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function jsonReq(
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: unknown } = {}
) {
  const resp = await fetch(`${BASE}${path}`, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await resp.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: resp.status, headers: resp.headers, data };
}

async function signDemo(params: {
  method: string;
  path: string;
  amountAtomic: string;
  scope: number;
  body: Record<string, unknown>;
  overrideNonce?: string;
  overrideSlot?: string;
}) {
  const res = await jsonReq("/api/demo/sign", { method: "POST", body: params });
  assert.equal(res.status, 200, `demo/sign failed: ${JSON.stringify(res.data)}`);
  return res.data.headers as Record<string, string>;
}

async function main() {
  console.log("\n=== BlockAuth Live Devnet End-to-End Suite ===\n");

  // 1. Health & Actor Discovery
  const health = await jsonReq("/health");
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  const { owner, agent, pda } = health.data.demoActors;
  console.log(`✔ [1/10] Health OK | Slot: ${health.data.slot} | PDA: ${pda}`);

  // Assicura stato pulito prima di partire
  const preReset = await jsonReq("/api/owner/reset", { method: "POST", body: {} });
  assert.equal(preReset.status, 200);
  await sleep(900);

  // 2. x402 Protocol Discovery (HTTP 402 + PAYMENT-REQUIRED header)
  const req402 = await jsonReq("/api/merchant/x402/requirements");
  assert.equal(req402.status, 402);
  assert.ok(req402.headers.get("payment-required"), "Missing PAYMENT-REQUIRED header");
  console.log("✔ [2/10] x402 Discovery OK | HTTP 402 + PAYMENT-REQUIRED header verified");

  // 3. RAIL 1 — x402 Authorized Spend (0.50 USDC) + On-Chain Audit Tx
  const x402Body = { asset: "SOL-USD", amountAtomic: "500000" };
  const x402Headers = await signDemo({
    method: "POST",
    path: "/api/merchant/x402/signal",
    amountAtomic: "500000",
    scope: SCOPES.X402_PAY,
    body: x402Body,
  });
  const x402Res = await jsonReq("/api/merchant/x402/signal", {
    method: "POST",
    headers: x402Headers,
    body: x402Body,
  });
  assert.equal(x402Res.status, 200, `x402 ALLOW failed: ${JSON.stringify(x402Res.data)}`);
  assert.ok(x402Res.data.auditTx);
  console.log(`✔ [3/10] Rail 1 (x402) ALLOW | ${x402Res.data.latencyMs}ms | ${x402Res.data.explorerUrl}`);
  await sleep(900);

  // 4. RAIL 2 — Pollar Payment Authorized (1.00 USDC) + On-Chain Audit Tx
  const pollarPayBody = {
    action: "pollar_pay",
    amountAtomic: "1000000",
    recipient: "pollar-merchant-treasury",
  };
  const pollarPayHeaders = await signDemo({
    method: "POST",
    path: "/api/pollar/execute",
    amountAtomic: "1000000",
    scope: SCOPES.POLLAR_PAY,
    body: pollarPayBody,
  });
  const pollarPayRes = await jsonReq("/api/pollar/execute", {
    method: "POST",
    headers: pollarPayHeaders,
    body: pollarPayBody,
  });
  assert.equal(pollarPayRes.status, 200, `Pollar pay failed: ${JSON.stringify(pollarPayRes.data)}`);
  console.log(`✔ [4/10] Rail 2 (Pollar Pay) ALLOW | ${pollarPayRes.data.latencyMs}ms | ${pollarPayRes.data.explorerUrl}`);
  await sleep(900);

  // 5. RAIL 2 — Pollar MCP READ Authorized (0 USDC) + On-Chain Audit Tx
  const mcpReadBody = { action: "mcp_read", amountAtomic: "0", mcpMethod: "tools/list" };
  const mcpReadHeaders = await signDemo({
    method: "POST",
    path: "/api/pollar/execute",
    amountAtomic: "0",
    scope: SCOPES.MCP_READ,
    body: mcpReadBody,
  });
  const mcpReadRes = await jsonReq("/api/pollar/execute", {
    method: "POST",
    headers: mcpReadHeaders,
    body: mcpReadBody,
  });
  assert.equal(mcpReadRes.status, 200, `MCP read failed: ${JSON.stringify(mcpReadRes.data)}`);
  console.log(
    `✔ [5/10] Rail 2 (Pollar MCP READ) ALLOW (${mcpReadRes.data.pollarResult.mode}) | ${mcpReadRes.data.explorerUrl}`
  );
  await sleep(900);

  // 6. ATTACK — Unauthorized Scope (MCP_WRITE -> 403 SCOPE_DENIED)
  const mcpWriteBody = { action: "mcp_write", amountAtomic: "0", mcpMethod: "tools/call" };
  const mcpWriteHeaders = await signDemo({
    method: "POST",
    path: "/api/pollar/execute",
    amountAtomic: "0",
    scope: SCOPES.MCP_WRITE,
    body: mcpWriteBody,
  });
  const mcpWriteRes = await jsonReq("/api/pollar/execute", {
    method: "POST",
    headers: mcpWriteHeaders,
    body: mcpWriteBody,
  });
  assert.equal(mcpWriteRes.status, 403);
  assert.equal(mcpWriteRes.data.code, "SCOPE_DENIED");
  console.log(`✔ [6/10] Attack Blocked (MCP_WRITE) | HTTP 403 ${mcpWriteRes.data.code} (${mcpWriteRes.data.latencyMs}ms)`);

  // 7. ATTACK — Exceeds Per-Tx Cap (9.00 USDC > 5.00 USDC -> 403 EXCEEDS_PER_TX_LIMIT)
  const overCapBody = { asset: "DRAIN-TREASURY", amountAtomic: "9000000" };
  const overCapHeaders = await signDemo({
    method: "POST",
    path: "/api/merchant/x402/signal",
    amountAtomic: "9000000",
    scope: SCOPES.X402_PAY,
    body: overCapBody,
  });
  const overCapRes = await jsonReq("/api/merchant/x402/signal", {
    method: "POST",
    headers: overCapHeaders,
    body: overCapBody,
  });
  assert.equal(overCapRes.status, 403);
  assert.equal(overCapRes.data.code, "EXCEEDS_PER_TX_LIMIT");
  console.log(`✔ [7/10] Attack Blocked (9 USDC Drain) | HTTP 403 ${overCapRes.data.code} (${overCapRes.data.latencyMs}ms)`);

  // 8. ATTACK — Replay Nonce (nonce=0 -> 403 REPLAY_DETECTED)
  const replayHeaders = await signDemo({
    method: "POST",
    path: "/api/merchant/x402/signal",
    amountAtomic: "500000",
    scope: SCOPES.X402_PAY,
    body: x402Body,
    overrideNonce: "0",
  });
  const replayRes = await jsonReq("/api/merchant/x402/signal", {
    method: "POST",
    headers: replayHeaders,
    body: x402Body,
  });
  assert.equal(replayRes.status, 403);
  assert.equal(replayRes.data.code, "REPLAY_DETECTED");
  console.log(`✔ [8/10] Attack Blocked (Replay Nonce) | HTTP 403 ${replayRes.data.code} (${replayRes.data.latencyMs}ms)`);

  // 9. GUARDIAN — Autonomous Circuit-Breaker -> Next Valid Request Blocked
  const tripRes = await jsonReq("/api/guardian/trip", {
    method: "POST",
    body: { reasonCode: 1, reason: "PROMPT_INJECTION_DETECTED" },
  });
  assert.equal(tripRes.status, 200);
  await sleep(900);

  const postTripHeaders = await signDemo({
    method: "POST",
    path: "/api/merchant/x402/signal",
    amountAtomic: "500000",
    scope: SCOPES.X402_PAY,
    body: x402Body,
  });
  const postTripRes = await jsonReq("/api/merchant/x402/signal", {
    method: "POST",
    headers: postTripHeaders,
    body: x402Body,
  });
  assert.equal(postTripRes.status, 403);
  assert.equal(postTripRes.data.code, "CIRCUIT_BREAKER_ACTIVE");
  console.log(
    `✔ [9/10] Guardian Circuit-Breaker | HTTP 403 ${postTripRes.data.code} | ${tripRes.data.explorerUrl}`
  );

  // 10. OWNER — Reset -> Kill-Switch -> Blocked -> Clean Reset + Telemetry Check
  const midReset = await jsonReq("/api/owner/reset", { method: "POST", body: {} });
  assert.equal(midReset.status, 200);
  await sleep(900);

  const killRes = await jsonReq("/api/owner/kill", { method: "POST", body: {} });
  assert.equal(killRes.status, 200);
  await sleep(900);

  const postKillHeaders = await signDemo({
    method: "POST",
    path: "/api/merchant/x402/signal",
    amountAtomic: "500000",
    scope: SCOPES.X402_PAY,
    body: x402Body,
  });
  const postKillRes = await jsonReq("/api/merchant/x402/signal", {
    method: "POST",
    headers: postKillHeaders,
    body: x402Body,
  });
  assert.equal(postKillRes.status, 403);
  assert.equal(postKillRes.data.code, "AGENT_KILLED");

  // Rimette il PDA pulito e attivo per Parte B
  const finalReset = await jsonReq("/api/owner/reset", { method: "POST", body: {} });
  assert.equal(finalReset.status, 200);
  await sleep(900);

  const livePolicy = await jsonReq(`/api/policy/${owner}/${agent}`);
  assert.equal(livePolicy.status, 200);
  assert.equal(livePolicy.data.policy.isActive, true);
  assert.equal(livePolicy.data.policy.circuitBroken, false);

  const eventsRes = await jsonReq("/api/events?limit=20");
  assert.equal(eventsRes.status, 200);
  assert.ok(eventsRes.data.events.length >= 10);

  console.log(
    `✔ [10/10] Owner Kill-Switch (${killRes.data.latencyMs}ms) + Clean Reset OK | Events recorded: ${eventsRes.data.events.length}`
  );
  console.log(`\nLive PDA State: txCount=${livePolicy.data.policy.txCount}, spentToday=${livePolicy.data.policy.spentToday}, isActive=${livePolicy.data.policy.isActive}`);
  console.log(`Explorer PDA:   ${livePolicy.data.explorerUrl}`);
  console.log("\nALL 10/10 END-TO-END LIVE DEVNET CHECKS PASSED!\n");
}

main().catch((err) => {
  console.error("\nE2E FAILED:", err);
  process.exit(1);
});
