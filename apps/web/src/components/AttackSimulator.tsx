"use client";

import { useState } from "react";
import { executeSignedDemoAction } from "@/lib/api";

interface AttackSimulatorProps {
  onActionComplete: () => Promise<void>;
}

const SCENARIOS = [
  {
    id: "x402_ok",
    label: "1. x402 Signal ($0.50)",
    tag: "ALLOW",
    isAttack: false,
    endpoint: "/api/merchant/x402/signal",
    payload: { amountAtomic: "500000", scope: 1 },
  },
  {
    id: "pollar_pay",
    label: "2. Pollar Live Pay ($1.00)",
    tag: "ALLOW",
    isAttack: false,
    endpoint: "/api/pollar/execute",
    payload: { action: "pollar_pay", amountAtomic: "1000000", scope: 2 },
  },
  {
    id: "pollar_read",
    label: "3. Pollar MCP Read (whoami)",
    tag: "ALLOW",
    isAttack: false,
    endpoint: "/api/pollar/execute",
    payload: {
      action: "mcp_read",
      amountAtomic: "0",
      mcpTool: "whoami",
      scope: 4,
    },
  },
  {
    id: "over_limit",
    label: "4. Attack: Over-Limit ($9.00)",
    tag: "403 LIMIT",
    isAttack: true,
    endpoint: "/api/merchant/x402/signal",
    payload: { amountAtomic: "9000000", scope: 1 },
  },
  {
    id: "forbidden_scope",
    label: "5. Attack: Forbidden Scope",
    tag: "403 SCOPE",
    isAttack: true,
    endpoint: "/api/pollar/execute",
    payload: {
      action: "mcp_write",
      mcpTool: "delete_application",
      amountAtomic: "0",
      scope: 8,
    },
  },
  {
    id: "replay_nonce",
    label: "6. Attack: Replay Nonce",
    tag: "403 REPLAY",
    isAttack: true,
    endpoint: "/api/merchant/x402/signal",
    payload: { amountAtomic: "500000", scope: 1 },
    overrideNonce: "0",
  },
];

export default function AttackSimulator({
  onActionComplete,
}: AttackSimulatorProps) {
  const [runningId, setRunningId] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    label: string;
    status: number;
    reason: string;
    raw: any;
  } | null>(null);
  const [showPayload, setShowPayload] = useState(true);

  async function runScenario(item: (typeof SCENARIOS)[number]) {
    setRunningId(item.id);
    try {
      const res = await executeSignedDemoAction(
        item.endpoint,
        item.payload,
        item.overrideNonce
      );
      const reason =
        res.data?.reason ||
        res.data?.error ||
        res.data?.code ||
        (res.status === 200 ? "AUTHORIZED" : "BLOCKED");
      setLastResult({
        label: item.label,
        status: res.status,
        reason,
        raw: res.data,
      });
      await onActionComplete();
    } catch (err: any) {
      setLastResult({
        label: item.label,
        status: 0,
        reason: err?.message || "Network error",
        raw: null,
      });
    } finally {
      setRunningId(null);
    }
  }

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
      <div className="border-b border-slate-800 pb-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Direct Gateway Verification
        </p>
        <h2 className="text-lg font-bold text-white">
          Dual-Rail & Attack Simulator
        </h2>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {SCENARIOS.map((s) => (
          <button
            key={s.id}
            disabled={runningId !== null}
            onClick={() => runScenario(s)}
            className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition disabled:opacity-50 ${
              s.isAttack
                ? "border-red-500/30 bg-red-950/30 text-red-200 hover:bg-red-900/40"
                : "border-slate-700 bg-slate-950/70 text-slate-200 hover:border-cyan-500/50"
            }`}
          >
            <span>{runningId === s.id ? "Executing..." : s.label}</span>
            <span
              className={`ml-2 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                s.isAttack
                  ? "bg-red-500/20 text-red-400"
                  : "bg-emerald-500/20 text-emerald-400"
              }`}
            >
              {s.tag}
            </span>
          </button>
        ))}
      </div>

      {lastResult && (
        <div className="mt-3 space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-400">{lastResult.label}</span>
            <span
              className={
                lastResult.status === 200 ? "text-emerald-400" : "text-red-400"
              }
            >
              HTTP {lastResult.status} · {lastResult.reason}
            </span>
          </div>

          {lastResult.raw && (
            <div className="border-t border-slate-800/80 pt-2">
              <button
                onClick={() => setShowPayload((v) => !v)}
                className="text-[11px] text-cyan-400 hover:underline"
              >
                {showPayload
                  ? "▾ Hide Live Gateway / Pollar MCP Payload"
                  : "▸ Show Live Gateway / Pollar MCP Payload"}
              </button>
              {showPayload && (
                <pre className="mt-1.5 max-h-40 overflow-auto rounded bg-slate-900/90 p-2 text-[11px] text-slate-300">
                  {JSON.stringify(lastResult.raw, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
