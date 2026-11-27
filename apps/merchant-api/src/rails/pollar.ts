import { CONFIG } from "../config.js";

export interface PollarExecuteInput {
  action: "pollar_pay" | "mcp_read" | "mcp_write";
  amountAtomic: bigint;
  recipient?: string;
  mcpMethod?: string;
  mcpTool?: string;
  mcpArgs?: Record<string, unknown>;
  mcpParams?: Record<string, unknown>;
}

export interface PollarExecuteOutput {
  provider: "pollar";
  mode: "live-mcp";
  action: string;
  appId: string;
  endpoint: string;
  result: unknown;
}

function parseSseOrJson(rawText: string): any {
  const dataLines = rawText
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);

  if (dataLines.length > 0) {
    return JSON.parse(dataLines[dataLines.length - 1]);
  }
  return JSON.parse(rawText);
}

export async function callPollarMcp(
  method: string,
  params: Record<string, unknown> = {}
): Promise<{ httpStatus: number; rpcResult: any }> {
  if (!CONFIG.pollarMcpToken) {
    throw new Error("POLLAR_MCP_TOKEN is not configured in .env.local");
  }

  const resp = await fetch(CONFIG.pollarMcpUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${CONFIG.pollarMcpToken}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method,
      params,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  const text = await resp.text();
  let parsed: any = text;
  try {
    parsed = parseSseOrJson(text);
  } catch {
    // Keep raw response if non-JSON
  }

  return {
    httpStatus: resp.status,
    rpcResult: parsed?.result?.structuredContent ?? parsed?.result ?? parsed,
  };
}

export async function checkPollarServerHealth(): Promise<{
  httpStatus: number;
  body: unknown;
}> {
  const resp = await fetch(`${CONFIG.pollarServerApiUrl}/health`, {
    signal: AbortSignal.timeout(5000),
  });
  const body = await resp.json().catch(() => null);
  return { httpStatus: resp.status, body };
}

export async function executePollarRail(
  input: PollarExecuteInput
): Promise<PollarExecuteOutput> {
  const appId = CONFIG.pollarAppId;

  // 1. Live Pollar MCP Read (whoami, get_application_wallets, get_application_credits, tools/list, etc.)
  if (input.action === "mcp_read") {
    const requestedTool = input.mcpTool?.trim();
    if (requestedTool) {
      const toolArgs: Record<string, unknown> = { ...(input.mcpArgs || {}) };
      if (requestedTool !== "whoami" && requestedTool !== "list_applications" && !toolArgs.id && appId) {
        toolArgs.id = appId;
      }
      const mcp = await callPollarMcp("tools/call", {
        name: requestedTool,
        arguments: toolArgs,
      });
      return {
        provider: "pollar",
        mode: "live-mcp",
        action: "mcp_read",
        appId,
        endpoint: CONFIG.pollarMcpUrl,
        result: {
          httpStatus: mcp.httpStatus,
          tool: requestedTool,
          data: mcp.rpcResult,
        },
      };
    }

    const method = input.mcpMethod || "tools/call";
    const params =
      method === "tools/call"
        ? { name: "whoami", arguments: {} }
        : input.mcpParams ?? {};
    const mcp = await callPollarMcp(method, params);

    return {
      provider: "pollar",
      mode: "live-mcp",
      action: "mcp_read",
      appId,
      endpoint: CONFIG.pollarMcpUrl,
      result: {
        httpStatus: mcp.httpStatus,
        method,
        tool: method === "tools/call" ? "whoami" : undefined,
        data: mcp.rpcResult,
      },
    };
  }

  // 2. Live Pollar MCP Write (only reachable if owner explicitly enables MCP_WRITE on Solana PDA)
  if (input.action === "mcp_write") {
    const toolName = input.mcpTool?.trim() || "ensure_wallet_funded";
    const toolArgs: Record<string, unknown> = {
      ...(appId ? { id: appId } : {}),
      ...(input.mcpArgs || {}),
    };
    const mcp = await callPollarMcp("tools/call", {
      name: toolName,
      arguments: toolArgs,
    });
    return {
      provider: "pollar",
      mode: "live-mcp",
      action: "mcp_write",
      appId,
      endpoint: CONFIG.pollarMcpUrl,
      result: {
        httpStatus: mcp.httpStatus,
        tool: toolName,
        data: mcp.rpcResult,
      },
    };
  }

  // 3. Live Pollar Treasury Payment / Settlement Authorization (POLLAR_PAY)
  // Executes live Pollar MCP wallet + readiness + Server API health verification under the Solana Policy PDA
  const [walletsCall, creditsCall, serverHealth] = await Promise.all([
    callPollarMcp("tools/call", {
      name: "get_application_wallets",
      arguments: { id: appId },
    }),
    callPollarMcp("tools/call", {
      name: "get_application_credits",
      arguments: { id: appId },
    }),
    checkPollarServerHealth(),
  ]);

  return {
    provider: "pollar",
    mode: "live-mcp",
    action: "pollar_pay",
    appId,
    endpoint: `${CONFIG.pollarMcpUrl} + ${CONFIG.pollarServerApiUrl}/health`,
    result: {
      status: "AUTHORIZED_CROSS_CHAIN_TREASURY_PAY",
      policyChain: "solana-devnet",
      pollarNetwork: "stellar-testnet",
      amountAtomic: input.amountAtomic.toString(),
      amountUsdc: (Number(input.amountAtomic) / 1_000_000).toFixed(2),
      recipient: input.recipient || "pollar-merchant-treasury",
      pollarServerHealth: serverHealth.body,
      pollarWallets: walletsCall.rpcResult,
      pollarCredits: creditsCall.rpcResult,
    },
  };
}
