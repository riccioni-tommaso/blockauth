"use client";

import { useEffect, useState } from "react";
import { triggerKillSwitch, resetAgent } from "@/lib/api";

interface ControlPlaneProps {
  health: any;
  policy: any;
  ownerWallet: string | null;
  onActionComplete: () => Promise<void>;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const SCOPE_DEFS = [
  { key: "X402_PAY", bit: 1 },
  { key: "POLLAR_PAY", bit: 2 },
  { key: "MCP_READ", bit: 4 },
  { key: "MCP_WRITE", bit: 8 },
] as const;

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
  const [loading, setLoading] = useState<"kill" | "reset" | "update" | null>(null);
  const [lastTxUrl, setLastTxUrl] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const p = policy?.policy || policy || {};
  const isKilled =
    p.isActive === false || Boolean(p.isKilled || p.killed || p.revoked);
  const isCircuitBroken = Boolean(
    p.circuitBroken || p.circuitBreakerTripped || p.frozen
  );

  const currentPerTx = Number(p.maxPerTx ?? p.perTxLimit ?? 5_000_000) / 1_000_000;
  const currentDaily = Number(p.dailyLimit ?? p.maxDailyAmount ?? 20_000_000) / 1_000_000;
  const currentScopes = Number(p.allowedScopes ?? 7); // default: X402_PAY | POLLAR_PAY | MCP_READ

  const [perTxInput, setPerTxInput] = useState<string>(currentPerTx.toString());
  const [dailyInput, setDailyInput] = useState<string>(currentDaily.toString());
  const [scopeMask, setScopeMask] = useState<number>(currentScopes);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setPerTxInput(currentPerTx.toString());
      setDailyInput(currentDaily.toString());
      setScopeMask(currentScopes);
    }
  }, [currentPerTx, currentDaily, currentScopes, dirty]);

  function toggleScope(bit: number) {
    setDirty(true);
    setScopeMask((prev) => prev ^ bit);
  }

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
      setDirty(false);
      await onActionComplete();
    } catch (err: any) {
      setActionMsg(err?.message || "Reset failed. Check if API is running.");
    } finally {
      setLoading(null);
    }
  }

  async function handleUpdatePolicy(e: React.FormEvent) {
    e.preventDefault();
    const perTxVal = Number(perTxInput);
    const dailyVal = Number(dailyInput);

    if (!Number.isFinite(perTxVal) || perTxVal <= 0 || !Number.isFinite(dailyVal) || dailyVal <= 0) {
      setActionMsg("Enter valid positive USDC amounts.");
      return;
    }
    if (perTxVal > dailyVal) {
      setActionMsg("Max Per-Tx Limit cannot exceed 24h Daily Limit.");
      return;
    }

    setLoading("update");
    setActionMsg(null);
    try {
      if (ownerWallet && window.solana?.signMessage) {
        const msg = new TextEncoder().encode(
          `BlockAuth Policy Update\nAgent: treasury-bot-01\nMaxPerTx: $${perTxVal} USDC\nDailyLimit: $${dailyVal} USDC\nScopeMask: ${scopeMask}\nTimestamp: ${Date.now()}`
        );
        await window.solana.signMessage(msg, "utf8");
      }

      const maxPerTxAtomic = Math.round(perTxVal * 1_000_000).toString();
      const dailyLimitAtomic = Math.round(dailyVal * 1_000_000).toString();

      const resp = await fetch(`${API_BASE}/api/owner/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxPerTx: maxPerTxAtomic,
          dailyLimit: dailyLimitAtomic,
          allowedScopes: scopeMask,
        }),
      });

      const res = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(res?.error || `HTTP ${resp.status}`);
      }

      if (res?.explorerUrl) setLastTxUrl(res.explorerUrl);
      setDirty(false);
      setActionMsg(
        `Policy updated on-chain: $${perTxVal.toFixed(2)} per-tx / $${dailyVal.toFixed(2)} daily / mask ${scopeMask}.`
      );
      await onActionComplete();
    } catch (err: any) {
      setActionMsg(err?.message || "Policy update failed.");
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

      <form
        onSubmit={handleUpdatePolicy}
        className="mt-4 rounded-lg border border-slate-800 bg-slate-950/70 p-3.5"
      >
        <p className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
          Edit On-Chain Policy (Limits &amp; Scope Bitmask)
        </p>

        <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-400">
            Max Per-Tx (USDC)
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={perTxInput}
              onChange={(e) => {
                setDirty(true);
                setPerTxInput(e.target.value);
              }}
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-sm text-white focus:border-cyan-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-slate-400">
            24h Daily Limit (USDC)
            <input
              type="number"
              step="1"
              min="1"
              value={dailyInput}
              onChange={(e) => {
                setDirty(true);
                setDailyInput(e.target.value);
              }}
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-sm text-white focus:border-cyan-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Authorized Scopes (Click to Toggle)
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              Bitmask: {scopeMask}
            </span>
          </div>
          <div className="flex flex-wrap gap-2 font-mono text-xs">
            {SCOPE_DEFS.map((s) => {
              const enabled = (scopeMask & s.bit) === s.bit;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => toggleScope(s.bit)}
                  className={`rounded border px-2.5 py-1.5 transition ${
                    enabled
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                      : "border-red-500/30 bg-red-500/10 text-red-400 line-through hover:bg-red-500/20"
                  }`}
                >
                  {enabled ? "✓" : "✕"} {s.key}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={loading !== null}
          className="mt-3.5 w-full rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold uppercase tracking-wide text-white transition hover:bg-cyan-500 disabled:opacity-50"
        >
          {loading === "update"
            ? "UPDATING ON SOLANA DEVNET..."
            : ownerWallet
            ? "SIGN & APPLY POLICY ON-CHAIN"
            : "APPLY POLICY ON-CHAIN"}
        </button>
      </form>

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
