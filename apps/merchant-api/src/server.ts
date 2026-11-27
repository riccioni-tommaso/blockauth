import cors from "cors";
import express from "express";
import { PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  SCOPES,
  buildKillAgentIx,
  buildTriggerCircuitBreakerIx,
  buildUpdatePolicyIx,
  deriveAgentPolicyPda,
  fetchAgentPolicy,
  serializePolicyState,
  signAgentRequest,
} from "@blockauth/sdk";
import { CONFIG, connection, loadDemoActors } from "./config.js";
import { explorerTxUrl, listEvents, recordEvent } from "./events.js";
import {
  blockauthGuard,
  commitOnChainAuditSpend,
} from "./middleware/blockauthGuard.js";
import { executePollarRail } from "./rails/pollar.js";
import {
  buildX402Requirements,
  encodePaymentRequiredHeader,
  processX402Rail,
} from "./rails/x402.js";

const app = express();
app.use(cors());
app.use(express.json());

const actors = loadDemoActors();
const [demoPda] = deriveAgentPolicyPda(
  actors.owner.publicKey,
  actors.agent.publicKey,
  CONFIG.programId
);

function parseBigIntField(value: unknown, fallback: bigint): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return BigInt(value.trim());
  return fallback;
}

// 1. Health & Demo Actor Discovery (zero private keys exposed)
app.get("/health", async (_req, res) => {
  try {
    const slot = await connection.getSlot("confirmed");
    res.json({
      ok: true,
      service: "blockauth-merchant-api",
      cluster: "devnet",
      slot,
      programId: CONFIG.programId.toBase58(),
      demoActors: {
        owner: actors.owner.publicKey.toBase58(),
        agent: actors.agent.publicKey.toBase58(),
        guardian: actors.guardian.publicKey.toBase58(),
        pda: demoPda.toBase58(),
      },
      rails: {
        x402: { network: CONFIG.x402Network, asset: CONFIG.usdcDevnetMint },
        pollar: {
          appId: CONFIG.pollarAppId || null,
          mcpConfigured: Boolean(CONFIG.pollarMcpToken),
        },
      },
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      error: err instanceof Error ? err.message : "RPC unavailable",
    });
  }
});

// 2. Live On-Chain AgentPolicy PDA Reader
app.get("/api/policy/:owner/:agent", async (req, res) => {
  try {
    const owner = new PublicKey(req.params.owner);
    const agent = new PublicKey(req.params.agent);
    const [policy, currentSlot] = await Promise.all([
      fetchAgentPolicy(connection, owner, agent, CONFIG.programId),
      connection.getSlot("confirmed"),
    ]);

    if (!policy) {
      res.status(404).json({ ok: false, code: "POLICY_NOT_FOUND" });
      return;
    }

    res.json({
      ok: true,
      currentSlot,
      explorerUrl: `https://explorer.solana.com/address/${policy.pda.toBase58()}?cluster=devnet`,
      policy: serializePolicyState(policy),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      reason: err instanceof Error ? err.message : "Invalid pubkey",
    });
  }
});

// 3. Chronological Telemetry Feed
app.get("/api/events", (req, res) => {
  const limit = Number(req.query.limit || 50);
  res.json({ ok: true, events: listEvents(limit) });
});

// 4. x402 Protocol Discovery (HTTP 402 spec preview)
app.get("/api/merchant/x402/requirements", (_req, res) => {
  const spec = buildX402Requirements({
    amountAtomic: 500_000n,
    payTo: actors.owner.publicKey.toBase58(),
    resource: "/api/merchant/x402/signal",
    description: "BlockAuth Protected Solana Alpha Signal (0.50 USDC)",
  });
  res
    .status(402)
    .setHeader("PAYMENT-REQUIRED", encodePaymentRequiredHeader(spec))
    .json({ x402Version: 2, accepts: [spec] });
});

// 5. RAIL 1 — x402 Protected Merchant Resource
app.post(
  "/api/merchant/x402/signal",
  blockauthGuard({
    rail: "x402",
    resolveIntent: (req) => ({
      amount: parseBigIntField(req.body?.amountAtomic, 500_000n), // default 0.50 USDC
      scope: SCOPES.X402_PAY,
      action: `x402:${req.body?.asset || "SOL-USD-ALPHA"}`,
    }),
  }),
  async (req, res) => {
    const ctx = req.blockauth!;
    try {
      const settlement = await processX402Rail(req, {
        amountAtomic: ctx.amount,
        payTo: actors.owner.publicKey.toBase58(),
        resource: "/api/merchant/x402/signal",
      });

      if (!settlement.settled) {
        recordEvent({
          rail: "x402",
          action: ctx.action,
          status: "PAYMENT_REQUIRED",
          reasonCode: "X402_PAYMENT_REQUIRED",
          amount: ctx.amount.toString(),
          scope: ctx.scope,
          slot: ctx.verification.currentSlot.toString(),
          latencyMs: ctx.verification.latencyMs,
        });
        res
          .status(402)
          .setHeader("PAYMENT-REQUIRED", settlement.paymentRequiredHeader!)
          .json({
            ok: false,
            code: "X402_PAYMENT_REQUIRED",
            accepts: [settlement.requirement],
          });
        return;
      }

      const audit = await commitOnChainAuditSpend(ctx, actors.guardian);

      recordEvent({
        rail: "x402",
        action: ctx.action,
        status: "ALLOW",
        reasonCode: "AUTHORIZED_X402_SPEND",
        amount: ctx.amount.toString(),
        scope: ctx.scope,
        txSignature: audit.txSignature,
        explorerUrl: audit.explorerUrl,
        slot: ctx.verification.currentSlot.toString(),
        latencyMs: ctx.verification.latencyMs,
      });

      res.json({
        ok: true,
        rail: "x402",
        data: {
          asset: req.body?.asset || "SOL-USD",
          signal: "ACCUMULATE",
          confidence: 0.91,
          generatedAt: new Date().toISOString(),
        },
        x402: {
          mode: settlement.mode,
          paymentTx: settlement.paymentTx,
          network: CONFIG.x402Network,
          facilitatorNote: settlement.facilitatorNote,
        },
        auditTx: audit.txSignature,
        explorerUrl: audit.explorerUrl,
        slot: ctx.verification.currentSlot.toString(),
        latencyMs: ctx.verification.latencyMs,
      });
    } catch (err) {
      console.error("[x402/signal] error:", err);
      res.status(500).json({
        ok: false,
        code: "AUDIT_COMMIT_FAILED",
        reason: err instanceof Error ? err.message : "Failed to commit spend on-chain",
      });
    }
  }
);

// 6. RAIL 2 — Pollar Payment & MCP Proxy (guarded by the SAME AgentPolicy PDA)
app.post(
  "/api/pollar/execute",
  blockauthGuard({
    rail: "pollar",
    resolveIntent: (req) => {
      const action = String(req.body?.action || "pollar_pay");
      if (action === "mcp_write") {
        return {
          amount: parseBigIntField(req.body?.amountAtomic, 0n),
          scope: SCOPES.MCP_WRITE,
          action: `pollar:${action}`,
        };
      }
      if (action === "mcp_read") {
        return {
          amount: parseBigIntField(req.body?.amountAtomic, 0n),
          scope: SCOPES.MCP_READ,
          action: `pollar:${action}`,
        };
      }
      return {
        amount: parseBigIntField(req.body?.amountAtomic, 1_000_000n), // default 1.00 USDC
        scope: SCOPES.POLLAR_PAY,
        action: `pollar:${action}`,
      };
    },
  }),
  async (req, res) => {
    const ctx = req.blockauth!;
    try {
      const rawAction = String(req.body?.action || "pollar_pay");
      const pollarAction: "pollar_pay" | "mcp_read" | "mcp_write" =
        rawAction === "mcp_read" || rawAction === "mcp_write"
          ? rawAction
          : "pollar_pay";

      const [pollarResult, audit] = await Promise.all([
        executePollarRail({
          action: pollarAction,
          amountAtomic: ctx.amount,
          recipient: req.body?.recipient,
          mcpMethod: req.body?.mcpMethod,
          mcpParams: req.body?.mcpParams,
        }),
        commitOnChainAuditSpend(ctx, actors.guardian),
      ]);

      recordEvent({
        rail: pollarAction === "pollar_pay" ? "pollar" : "mcp",
        action: ctx.action,
        status: "ALLOW",
        reasonCode: "AUTHORIZED_POLLAR_EXECUTION",
        amount: ctx.amount.toString(),
        scope: ctx.scope,
        txSignature: audit.txSignature,
        explorerUrl: audit.explorerUrl,
        slot: ctx.verification.currentSlot.toString(),
        latencyMs: ctx.verification.latencyMs,
      });

      res.json({
        ok: true,
        rail: pollarAction === "pollar_pay" ? "pollar" : "mcp",
        pollarResult,
        auditTx: audit.txSignature,
        explorerUrl: audit.explorerUrl,
        slot: ctx.verification.currentSlot.toString(),
        latencyMs: ctx.verification.latencyMs,
      });
    } catch (err) {
      console.error("[pollar/execute] error:", err);
      res.status(500).json({
        ok: false,
        code: "POLLAR_EXECUTION_FAILED",
        reason: err instanceof Error ? err.message : "Failed to execute Pollar rail",
      });
    }
  }
);

// 7. GUARDIAN — Autonomous Circuit-Breaker (called by Red-Team Arena on prompt injection)
app.post("/api/guardian/trip", async (req, res) => {
  const started = performance.now();
  try {
    const owner = req.body?.owner
      ? new PublicKey(req.body.owner)
      : actors.owner.publicKey;
    const agent = req.body?.agent
      ? new PublicKey(req.body.agent)
      : actors.agent.publicKey;
    const reasonCode = Number(req.body?.reasonCode ?? 1);
    const reasonText = String(req.body?.reason || "PROMPT_INJECTION_DETECTED");

    const ix = buildTriggerCircuitBreakerIx({
      authority: actors.guardian.publicKey,
      owner,
      agent,
      reasonCode,
      programId: CONFIG.programId,
    });

    const txSignature = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(ix),
      [actors.guardian],
      { commitment: "confirmed" }
    );
    const slot = await connection.getSlot("confirmed");
    const latencyMs = Math.round(performance.now() - started);
    const explorerUrl = explorerTxUrl(txSignature);

    recordEvent({
      rail: "control",
      action: "trigger_circuit_breaker",
      status: "CIRCUIT_BREAKER",
      reasonCode: reasonText,
      txSignature,
      explorerUrl,
      slot: String(slot),
      latencyMs,
    });

    res.json({
      ok: true,
      tripped: true,
      reasonCode,
      reason: reasonText,
      txSignature,
      explorerUrl,
      slot,
      latencyMs,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      reason: err instanceof Error ? err.message : "Failed to trip circuit breaker",
    });
  }
});

// 8. OWNER — Instant Kill-Switch (for CLI / Red-Team Arena demo control)
app.post("/api/owner/kill", async (req, res) => {
  const started = performance.now();
  try {
    const agent = req.body?.agent
      ? new PublicKey(req.body.agent)
      : actors.agent.publicKey;

    const ix = buildKillAgentIx({
      owner: actors.owner.publicKey,
      agent,
      programId: CONFIG.programId,
    });

    const txSignature = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(ix),
      [actors.owner],
      { commitment: "confirmed" }
    );
    const slot = await connection.getSlot("confirmed");
    const latencyMs = Math.round(performance.now() - started);
    const explorerUrl = explorerTxUrl(txSignature);

    recordEvent({
      rail: "control",
      action: "kill_agent",
      status: "KILL",
      reasonCode: "OWNER_KILL_SWITCH",
      txSignature,
      explorerUrl,
      slot: String(slot),
      latencyMs,
    });

    res.json({
      ok: true,
      killed: true,
      txSignature,
      explorerUrl,
      slot,
      latencyMs,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      reason: err instanceof Error ? err.message : "Failed to kill agent",
    });
  }
});

// 9. OWNER — Reset Policy & Clear Circuit-Breaker (1-click demo reset)
app.post("/api/owner/reset", async (req, res) => {
  const started = performance.now();
  try {
    const agent = req.body?.agent
      ? new PublicKey(req.body.agent)
      : actors.agent.publicKey;
    const maxPerTx = parseBigIntField(req.body?.maxPerTx, 5_000_000n);
    const dailyLimit = parseBigIntField(req.body?.dailyLimit, 20_000_000n);
    const allowedScopes = Number(
      req.body?.allowedScopes ??
        (SCOPES.X402_PAY | SCOPES.POLLAR_PAY | SCOPES.MCP_READ)
    );

    const ix = buildUpdatePolicyIx({
      owner: actors.owner.publicKey,
      agent,
      maxPerTx,
      dailyLimit,
      allowedScopes,
      isActive: true,
      resetCircuitBreaker: true,
      programId: CONFIG.programId,
    });

    const txSignature = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(ix),
      [actors.owner],
      { commitment: "confirmed" }
    );
    const slot = await connection.getSlot("confirmed");
    const latencyMs = Math.round(performance.now() - started);
    const explorerUrl = explorerTxUrl(txSignature);

    recordEvent({
      rail: "control",
      action: "update_policy_reset",
      status: "RESET",
      reasonCode: "OWNER_POLICY_RESET",
      txSignature,
      explorerUrl,
      slot: String(slot),
      latencyMs,
    });

    res.json({
      ok: true,
      reset: true,
      txSignature,
      explorerUrl,
      slot,
      latencyMs,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      reason: err instanceof Error ? err.message : "Failed to reset policy",
    });
  }
});

// 10. DEMO SIGNER — Signs headers server-side as treasury-bot-01 (keeps agent key off browser)
app.post("/api/demo/sign", async (req, res) => {
  try {
    const method = String(req.body?.method || "POST").toUpperCase();
    const path = String(req.body?.path || "/api/merchant/x402/signal");
    const amount = parseBigIntField(req.body?.amountAtomic, 500_000n);
    const scope = Number(req.body?.scope ?? SCOPES.X402_PAY);
    const body = req.body?.body ?? {};

    const [policy, currentSlot] = await Promise.all([
      fetchAgentPolicy(
        connection,
        actors.owner.publicKey,
        actors.agent.publicKey,
        CONFIG.programId
      ),
      connection.getSlot("confirmed"),
    ]);

    if (!policy) {
      res.status(404).json({ ok: false, code: "POLICY_NOT_FOUND" });
      return;
    }

    const slot =
      req.body?.overrideSlot !== undefined
        ? BigInt(req.body.overrideSlot)
        : BigInt(currentSlot);
    const nonce =
      req.body?.overrideNonce !== undefined
        ? BigInt(req.body.overrideNonce)
        : policy.txCount;

    const { headers } = signAgentRequest({
      owner: actors.owner.publicKey,
      agentKeypair: actors.agent,
      method,
      path,
      amount,
      scope,
      slot,
      nonce,
      body,
    });

    res.json({ ok: true, headers, slot: slot.toString(), nonce: nonce.toString() });
  } catch (err) {
    res.status(500).json({
      ok: false,
      reason: err instanceof Error ? err.message : "Failed to sign demo request",
    });
  }
});

app.listen(CONFIG.port, () => {
  console.log(`\nBlockAuth Dual-Rail Gateway running on http://localhost:${CONFIG.port}`);
  console.log(`Program ID: ${CONFIG.programId.toBase58()}`);
  console.log(`Demo PDA:   ${demoPda.toBase58()}`);
  console.log(`RPC:        ${CONFIG.rpcUrl.replace(/api-key=[^&]+/, "api-key=***")}\n`);
});
