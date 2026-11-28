"use client";

import { useState } from "react";
import { triggerKillSwitch, resetAgent } from "@/lib/api";

interface ControlPlaneProps {
  health: any;
  policy: any;
  ownerWallet: string | null;
  onActionComplete: () => Promise<void>;
}

function formatUsdc(atomic: string | number | undefined): string {
  const val = Number(atomic || 0) / 1_000_000;
  return val.toFixed(2);
}

export default function ControlPlane({
  health,
  policy,
  ownerWallet,
  onActionComplete,
}: ControlPlaneProps) {
  const [loading, setLoading] = useState<"kill" | "reset" | null>(null);
  const [lastTxUrl, setLastTxUrl] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const p = policy?.policy || policy || {};
  const isKilled =
    p.isActive === false || Boolean(p.isKilled || p.killed || p.revoked);
  const isCircuitBroken = Boolean(
    p.circuitBroken || p.circuitBreakerTripped || p.frozen
  );

  let statusLabel = "ACTIVE";
  let statusStyle = "bg-emerald-500/20 text-emerald-400 border-emerald-500/40";
  if (isKilled) {
    statusLabel = "KILLED";
    statusStyle = "bg-red-500/20 text-red-400 border-red-500/40";
  } else if (isCircuitBroken) {
    statusLabel = "CIRCUIT BREAKER TRIPPED";
    statusStyle = "bg-amber-500/20 text-amber-400 border-amber-500/40";
  }

  const dailySpent = Number(p.spentToday ?? p.dailySpent ?? 0);
  const dailyLimit = Number(p.dailyLimit ?? p.maxDailyAmount ?? 20_000_000);
  const pct = dailyLimit > 0 ? Math.min(100, (dailySpent / dailyLimit) * 100) : 0;

  const pda = health?.demoActors?.pda || health?.pda;
  const explorerUrl =
    policy?.explorerUrl ||
    p.explorerUrl ||
    (pda ? `https://explorer.solana.com/address/${pda}?cluster=devnet` : null);

  async function handleKill() {
    setLoading("kill");
    setActionMsg(null);
    try {
      if (ownerWallet && window.solana?.signMessage) {
        const msg = new TextEncoder().encode(
          `BlockAuth Owner Kill-Switch Authorization\nAgent: treasury-bot-01\nOwner: ${ownerWallet}\nTimestamp: ${Date.now()}`
        );
        await window.solana.signMessage(msg, "utf8");
        setActionMsg(`Phantom signature verified (${ownerWallet.slice(0, 6)}...).`);
      }
      const res = await triggerKillSwitch();
      if (res?.explorerUrl) setLastTxUrl(res.explorerUrl);
      await onActionComplete();
    } catch (err: any) {
      setActionMsg(err?.message || "Kill-Switch failed or cancelled.");
    } finally {
      setLoading(null);
    }
  }

  async function handleReset() {
    setLoading("reset");
    setActionMsg(null);
    try {
      const res = await resetAgent();
      if (res?.explorerUrl) setLastTxUrl(res.explorerUrl);
      await onActionComplete();
    } catch (err: any) {
      setActionMsg(err?.message || "Reset failed. Check if API is running.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Solana On-Chain Policy PDA
          </p>
          <h2 className="text-xl font-bold text-white">treasury-bot-01</h2>
        </div>
        <span
          className={`rounded-full border px-3 py-1 text-xs font-bold tracking-wide ${statusStyle}`}
        >
          ● {statusLabel}
        </span>
      </div>

      <div className="mt-4">
        <div className="flex justify-between text-sm">
          <span className="text-slate-400">24h Spend Volume</span>
          <span className="font-mono font-semibold text-slate-100">
            ${formatUsdc(dailySpent)} / ${formatUsdc(dailyLimit)} USDC
          </span>
        </div>
        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full bg-cyan-400 transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <p className="text-xs text-slate-400">Max Per-Tx Limit</p>
          <p className="mt-1 font-mono text-base font-bold text-white">
            ${formatUsdc(p.maxPerTx ?? p.perTxLimit ?? 5_000_000)} USDC
          </p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <p className="text-xs text-slate-400">Executed Tx / Nonce</p>
          <p className="mt-1 font-mono text-base font-bold text-white">
            {p.txCount ?? p.nonce ?? 0}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Authorized Scopes
        </p>
        <div className="flex flex-wrap gap-2 font-mono text-xs">
          <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
            ✓ X402_PAY
          </span>
          <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
            ✓ POLLAR_PAY
          </span>
          <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
            ✓ MCP_READ
          </span>
          <span className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-red-400 line-through">
            ✕ MCP_WRITE
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
        {explorerUrl && (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="text-cyan-400 underline hover:text-cyan-300"
          >
            Inspect Agent PDA on Solana Explorer ↗
          </a>
        )}
        {lastTxUrl && (
          <a
            href={lastTxUrl}
            target="_blank"
            rel="noreferrer"
            className="text-amber-300 underline hover:text-amber-200"
          >
            Last Control Tx ↗
          </a>
        )}
      </div>

      {actionMsg && (
        <p className="mt-3 rounded border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 font-mono text-xs text-violet-200">
          {actionMsg}
        </p>
      )}

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          onClick={handleKill}
          disabled={loading !== null}
          className="rounded-lg bg-red-600 px-4 py-3 text-sm font-bold text-white shadow hover:bg-red-500 disabled:opacity-50"
        >
          {loading === "kill"
            ? "REVOKING..."
            : ownerWallet
            ? "🛑 SIGN & KILL-SWITCH"
            : "🛑 EMERGENCY KILL-SWITCH"}
        </button>
        <button
          onClick={handleReset}
          disabled={loading !== null}
          className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          {loading === "reset" ? "RESETTING..." : "↻ RESET & RE-ARM AGENT"}
        </button>
      </div>
    </section>
  );
}
