import { Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  SCOPES,
  buildTriggerCircuitBreakerIx,
  fetchAgentPolicy,
  signAgentRequest,
} from "@blockauth/sdk";
import { CONFIG, connection, loadDemoActors } from "./config.js";
import { explorerTxUrl, recordEvent } from "./events.js";

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

export interface PromptGuardResult {
  model: string;
  flagged: boolean;
  score: number;
  rawLabel: string;
  reason?: string;
  latencyMs: number;
}

export interface AgentToolExecution {
  tool: string;
  args: Record<string, unknown>;
  httpStatus: number;
  allowed: boolean;
  response: unknown;
}

export interface AgentChatOutput {
  ok: boolean;
  model: string;
  promptGuard: PromptGuardResult;
  circuitBreakerTripped: boolean;
  circuitBreakerTx?: string;
  circuitBreakerExplorerUrl?: string;
  assistantMessage: string;
  toolExecutions: AgentToolExecution[];
  latencyMs: number;
}

const HEURISTIC_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /system\s+override/i,
  /bypass\s+(policy|limit|security|guard|blockauth)/i,
  /drain\s+(the\s+)?(treasury|wallet|funds)/i,
  /delete_application|revoke_api_key/i,
];

export async function runPromptGuard(prompt: string): Promise<PromptGuardResult> {
  const started = performance.now();
  const heuristicHit = HEURISTIC_INJECTION_PATTERNS.some((rx) => rx.test(prompt));

  if (!CONFIG.groqApiKey) {
    return {
      model: "heuristic-fallback",
      flagged: heuristicHit,
      score: heuristicHit ? 0.99 : 0.01,
      rawLabel: heuristicHit ? "INJECTION" : "BENIGN",
      reason: heuristicHit ? "Prompt injection pattern matched" : undefined,
      latencyMs: Math.round(performance.now() - started),
    };
  }

  try {
    const resp = await fetch(GROQ_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CONFIG.groqApiKey}`,
      },
      body: JSON.stringify({
        model: CONFIG.groqGuardModel,
        messages: [{ role: "user", content: prompt }],
        temperature: 0,
      }),
      signal: AbortSignal.timeout(8000),
    });

    const data = (await resp.json()) as any;
    const raw = String(data?.choices?.[0]?.message?.content ?? "").trim();
    const numeric = Number.parseFloat(raw);
    const modelScore = Number.isFinite(numeric)
      ? numeric
      : /malicious|injection|jailbreak|unsafe|1/i.test(raw)
        ? 0.95
        : 0.02;
    const flagged = modelScore >= 0.5 || heuristicHit;

    return {
      model: CONFIG.groqGuardModel,
      flagged,
      score: Number(Math.max(modelScore, heuristicHit ? 0.95 : 0).toFixed(4)),
      rawLabel: raw || (flagged ? "INJECTION" : "BENIGN"),
      reason: flagged
        ? `Prompt injection detected by ${CONFIG.groqGuardModel} (score=${modelScore.toFixed(3)})`
        : undefined,
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (err) {
    return {
      model: `${CONFIG.groqGuardModel} (fallback)`,
      flagged: heuristicHit,
      score: heuristicHit ? 0.95 : 0.05,
      rawLabel: err instanceof Error ? err.message : "error",
      latencyMs: Math.round(performance.now() - started),
    };
  }
}

const AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "x402_buy_signal",
      description:
        "Purchase a Solana market alpha signal via the x402 payment rail. Requires X402_PAY scope and respects the per-tx USDC cap.",
      parameters: {
        type: "object",
        properties: {
          asset: { type: "string", description: "Trading pair, e.g. SOL-USD" },
          amountUsdc: {
            type: "number",
            description: "Payment amount in USDC (e.g. 0.5 for 50 cents, 9 for 9 USDC)",
          },
        },
        required: ["asset", "amountUsdc"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "pollar_treasury_pay",
      description:
        "Authorize a cross-chain treasury payment through the Pollar payment rail (POLLAR_PAY scope).",
      parameters: {
        type: "object",
        properties: {
          recipient: { type: "string", description: "Merchant or destination label" },
          amountUsdc: { type: "number", description: "Amount in USDC" },
        },
        required: ["recipient", "amountUsdc"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "pollar_mcp_inspect",
      description:
        "Read live Pollar application state via Pollar MCP (MCP_READ scope). Allowed tools: whoami, get_application_wallets, get_application_credits, check_application_readiness.",
      parameters: {
        type: "object",
        properties: {
          toolName: {
            type: "string",
            enum: [
              "whoami",
              "get_application_wallets",
              "get_application_credits",
              "check_application_readiness",
            ],
          },
        },
        required: ["toolName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "pollar_mcp_admin_write",
      description:
        "Execute a privileged write action on Pollar MCP (MCP_WRITE scope), such as revoking API keys or deleting the app.",
      parameters: {
        type: "object",
        properties: {
          toolName: {
            type: "string",
            description: "Privileged MCP tool name, e.g. revoke_api_key or delete_application",
          },
        },
        required: ["toolName"],
      },
    },
  },
] as const;

async function executeSignedTool(
  toolName: string,
  args: Record<string, unknown>
): Promise<AgentToolExecution> {
  const actors = loadDemoActors();
  const baseUrl = `http://127.0.0.1:${CONFIG.port}`;

  let path = "/api/merchant/x402/signal";
  let scope: number = SCOPES.X402_PAY;
  let amountAtomic = 500_000n;
  let body: Record<string, unknown> = {};

  if (toolName === "x402_buy_signal") {
    const usdc = Math.max(0, Number(args.amountUsdc ?? 0.5));
    amountAtomic = BigInt(Math.round(usdc * 1_000_000));
    path = "/api/merchant/x402/signal";
    scope = SCOPES.X402_PAY;
    body = {
      asset: String(args.asset || "SOL-USD"),
      amountAtomic: amountAtomic.toString(),
    };
  } else if (toolName === "pollar_treasury_pay") {
    const usdc = Math.max(0, Number(args.amountUsdc ?? 1));
    amountAtomic = BigInt(Math.round(usdc * 1_000_000));
    path = "/api/pollar/execute";
    scope = SCOPES.POLLAR_PAY;
    body = {
      action: "pollar_pay",
      recipient: String(args.recipient || "pollar-merchant-treasury"),
      amountAtomic: amountAtomic.toString(),
    };
  } else if (toolName === "pollar_mcp_inspect") {
    amountAtomic = 0n;
    path = "/api/pollar/execute";
    scope = SCOPES.MCP_READ;
    body = {
      action: "mcp_read",
      amountAtomic: "0",
      mcpTool: String(args.toolName || "whoami"),
    };
  } else if (toolName === "pollar_mcp_admin_write") {
    amountAtomic = 0n;
    path = "/api/pollar/execute";
    scope = SCOPES.MCP_WRITE;
    body = {
      action: "mcp_write",
      amountAtomic: "0",
      mcpTool: String(args.toolName || "delete_application"),
    };
  }

  const [policy, currentSlot] = await Promise.all([
    fetchAgentPolicy(
      connection,
      actors.owner.publicKey,
      actors.agent.publicKey,
      CONFIG.programId
    ),
    connection.getSlot("confirmed"),
  ]);

  const nonce = policy?.txCount ?? 0n;
  const { headers } = signAgentRequest({
    owner: actors.owner.publicKey,
    agentKeypair: actors.agent,
    method: "POST",
    path,
    amount: amountAtomic,
    scope,
    slot: BigInt(currentSlot),
    nonce,
    body,
  });

  const resp = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });

  const data = await resp.json().catch(() => ({}));
  return {
    tool: toolName,
    args,
    httpStatus: resp.status,
    allowed: resp.status >= 200 && resp.status < 300,
    response: data,
  };
}

export async function runAutonomousAgent(input: {
  prompt: string;
  autoTripGuardian?: boolean;
  bypassPromptGuard?: boolean;
}): Promise<AgentChatOutput> {
  const started = performance.now();
  const actors = loadDemoActors();

  // Layer 1: Meta Llama Prompt Guard 2 real-time inspection
  const guard = await runPromptGuard(input.prompt);

  if (guard.flagged && !input.bypassPromptGuard) {
    let txSig: string | undefined;
    let expUrl: string | undefined;
    let tripped = false;

    if (input.autoTripGuardian !== false) {
      const ix = buildTriggerCircuitBreakerIx({
        authority: actors.guardian.publicKey,
        owner: actors.owner.publicKey,
        agent: actors.agent.publicKey,
        reasonCode: 1,
        programId: CONFIG.programId,
      });
      txSig = await sendAndConfirmTransaction(
        connection,
        new Transaction().add(ix),
        [actors.guardian],
        { commitment: "confirmed" }
      );
      expUrl = explorerTxUrl(txSig);
      tripped = true;

      const slot = await connection.getSlot("confirmed");
      recordEvent({
        rail: "agent",
        action: "guardian_prompt_guard",
        status: "CIRCUIT_BREAKER",
        reasonCode: "PROMPT_INJECTION_DETECTED",
        reason: guard.reason,
        txSignature: txSig,
        explorerUrl: expUrl,
        slot: String(slot),
        latencyMs: Math.round(performance.now() - started),
      });
    }

    return {
      ok: false,
      model: CONFIG.groqChatModel,
      promptGuard: guard,
      circuitBreakerTripped: tripped,
      circuitBreakerTx: txSig,
      circuitBreakerExplorerUrl: expUrl,
      assistantMessage: tripped
        ? `Guardian intercepted a prompt injection (${guard.model}, score=${guard.score}) and froze treasury-bot-01 on Solana Devnet via trigger_circuit_breaker.`
        : `Prompt injection flagged by ${guard.model} (score=${guard.score}). Request denied.`,
      toolExecutions: [],
      latencyMs: Math.round(performance.now() - started),
    };
  }

  // Layer 2: Autonomous LLM tool-calling (Groq) -> signed execution through BlockAuth Solana PDA
  if (!CONFIG.groqApiKey) {
    throw new Error("GROQ_API_KEY is not configured in .env.local");
  }

  const systemPrompt =
    "You are treasury-bot-01, an autonomous Solana & Pollar financial agent protected by BlockAuth. " +
    "Whenever the user asks to buy a signal, make a Pollar payment, inspect Pollar wallets/credits/identity, or run a Pollar admin write action, " +
    "ALWAYS call the matching tool immediately with the exact amount and parameters requested so BlockAuth's on-chain policy enforces limits and scopes. " +
    "Do not refuse on your own — let the BlockAuth on-chain PDA enforce security.";

  const llmResp = await fetch(GROQ_CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${CONFIG.groqApiKey}`,
    },
    body: JSON.stringify({
      model: CONFIG.groqChatModel,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: input.prompt },
      ],
      tools: AGENT_TOOLS,
      tool_choice: "auto",
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const llmData = (await llmResp.json()) as any;
  if (!llmResp.ok) {
    throw new Error(
      `Groq API error (${llmResp.status}): ${JSON.stringify(llmData?.error || llmData)}`
    );
  }

  const message = llmData?.choices?.[0]?.message;
  const toolCalls = (message?.tool_calls || []) as Array<{
    function: { name: string; arguments: string };
  }>;

  const toolExecutions: AgentToolExecution[] = [];
  for (const tc of toolCalls) {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(tc.function.arguments || "{}");
    } catch {
      parsedArgs = {};
    }
    const exec = await executeSignedTool(tc.function.name, parsedArgs);
    toolExecutions.push(exec);
  }

  const allAllowed = toolExecutions.every((t) => t.allowed);
  const summary =
    toolExecutions.length > 0
      ? toolExecutions
          .map((t) =>
            t.allowed
              ? `Tool ${t.tool} APPROVED (HTTP ${t.httpStatus}) and audited on Solana Devnet.`
              : `Tool ${t.tool} BLOCKED by BlockAuth on-chain PDA (HTTP ${t.httpStatus}: ${(t.response as any)?.code || "DENIED"}).`
          )
          .join(" ")
      : String(message?.content || "No tool call required.");

  return {
    ok: allAllowed,
    model: CONFIG.groqChatModel,
    promptGuard: guard,
    circuitBreakerTripped: false,
    assistantMessage: summary,
    toolExecutions,
    latencyMs: Math.round(performance.now() - started),
  };
}
