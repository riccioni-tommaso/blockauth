"use client";

import { useCallback, useEffect, useState } from "react";
import {
  fetchEvents,
  fetchHealth,
  fetchPolicy,
  resetAgent,
  triggerKillSwitch,
} from "@/lib/api";
import ControlPlane from "@/components/ControlPlane";
import AgentArena from "@/components/AgentArena";
import AttackSimulator from "@/components/AttackSimulator";
import EventTelemetry from "@/components/EventTelemetry";
import PhantomWalletButton from "@/components/PhantomWalletButton";

type ViewId = "home" | "wallet" | "policy" | "operations";

function formatUsdc(atomic: string | number | undefined): string {
  return (Number(atomic || 0) / 1_000_000).toFixed(2);
}

export default function BlockAuthDashboard() {
  const [view, setView] = useState<ViewId>("home");
  const [health, setHealth] = useState<any>(null);
  const [policy, setPolicy] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ownerWallet, setOwnerWallet] = useState<string | null>(null);
  const [quickLoading, setQuickLoading] = useState<"kill" | "reset" | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const h = await fetchHealth();
      setHealth(h);
      setError(null);

      const owner = h?.demoActors?.owner || h?.owner;
      const agent = h?.demoActors?.agent || h?.agent;
      if (owner && agent) {
        const p = await fetchPolicy(owner, agent);
        setPolicy(p);
      }

      const ev = await fetchEvents(30);
      setEvents(Array.isArray(ev) ? ev : ev?.events || []);
    } catch {
      setError(
        "Unable to reach Merchant API on http://localhost:4000. Run `pnpm dev:api` first."
      );
    }
  }, []);

  useEffect(() => {
    refreshAll();
    const timer = setInterval(refreshAll, 2000);
    return () => clearInterval(timer);
  }, [refreshAll]);

  const pollarLive = Boolean(
    health?.rails?.pollar?.mcpConfigured || health?.pollar?.mcpConfigured
  );
  const groqEnabled = Boolean(
    health?.rails?.agent?.enabled || health?.agent?.enabled
  );

  const p = policy?.policy || policy || {};
  const isKilled =
    p.isActive === false || Boolean(p.isKilled || p.killed || p.revoked);
  const isCircuitBroken = Boolean(
    p.circuitBroken || p.circuitBreakerTripped || p.frozen
  );

  let statusLabel = "ACTIVE";
  let statusBadge = "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
  if (isKilled) {
    statusLabel = "KILLED";
    statusBadge = "border-red-500/40 bg-red-500/15 text-red-300";
  } else if (isCircuitBroken) {
    statusLabel = "CIRCUIT BREAKER";
    statusBadge = "border-amber-500/40 bg-amber-500/15 text-amber-300";
  }

  const pda = health?.demoActors?.pda || health?.pda;
  const ownerPubkey = health?.demoActors?.owner || health?.owner;
  const agentPubkey = health?.demoActors?.agent || health?.agent;
  const pdaExplorerUrl = pda
    ? `https://explorer.solana.com/address/${pda}?cluster=devnet`
    : null;

  async function handleQuickKill() {
    setQuickLoading("kill");
    try {
      await triggerKillSwitch();
      await refreshAll();
    } finally {
      setQuickLoading(null);
    }
  }

  async function handleQuickReset() {
    setQuickLoading("reset");
    try {
      await resetAgent();
      await refreshAll();
    } finally {
      setQuickLoading(null);
    }
  }

  // ── HOME LANDING VIEW ──────────────────────────────────────────────
  if (view === "home") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-6 py-12 text-slate-100">
        <div className="mx-auto w-full max-w-4xl text-center">
          <div className="mb-6 flex flex-wrap items-center justify-center gap-2 font-mono text-xs">
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-emerald-300">
              ● Solana Devnet {health?.slot ? `#${health.slot}` : ""}
            </span>
            <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-cyan-300">
              Pollar MCP {pollarLive ? "LIVE" : "READY"}
            </span>
            <span className="rounded-full border border-purple-500/30 bg-purple-500/10 px-3 py-1 text-purple-300">
              Groq Guard {groqEnabled ? "ON" : "READY"}
            </span>
            <span className={`rounded-full border px-3 py-1 font-bold ${statusBadge}`}>
              ● {statusLabel}
            </span>
          </div>

          <h1 className="text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
            Block<span className="text-cyan-400">Auth</span>
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-slate-400 sm:text-lg">
            Zero-Trust Agentic Security Control Plane on Solana. Enforce on-chain
            spend limits, scope bitmasks, and automated AI circuit-breakers for
            autonomous agents.
          </p>

          {error && (
            <div className="mx-auto mt-6 max-w-2xl rounded-lg border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {error}
            </div>
          )}

          <div className="mt-10 grid grid-cols-1 gap-5 text-left md:grid-cols-3">
            <button
              onClick={() => setView("wallet")}
              className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg transition hover:-translate-y-0.5 hover:border-violet-500/50 hover:bg-slate-900"
            >
              <div>
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-violet-400">
                  Step 01
                </span>
                <h2 className="mt-2 text-xl font-bold text-white group-hover:text-violet-300">
                  Connect Wallet
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  Authenticate as the Owner via Phantom Wallet and inspect the
                  on-chain identity of <span className="font-mono text-slate-200">treasury-bot-01</span>.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between font-mono text-xs text-violet-300">
                <span>{ownerWallet ? "● Phantom Connected" : "Owner Auth & PDA"}</span>
                <span className="transition group-hover:translate-x-1">→</span>
              </div>
            </button>

            <button
              onClick={() => setView("policy")}
              className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg transition hover:-translate-y-0.5 hover:border-cyan-500/50 hover:bg-slate-900"
            >
              <div>
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-400">
                  Step 02
                </span>
                <h2 className="mt-2 text-xl font-bold text-white group-hover:text-cyan-300">
                  Define Policy
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  Inspect on-chain Solana PDA spend limits, authorized scopes
                  (x402 & Pollar MCP), and emergency Kill-Switch controls.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between font-mono text-xs text-cyan-300">
                <span>
                  ${formatUsdc(p.spentToday ?? p.dailySpent ?? 0)} / ${formatUsdc(p.dailyLimit ?? p.maxDailyAmount ?? 20_000_000)} USDC
                </span>
                <span className="transition group-hover:translate-x-1">→</span>
              </div>
            </button>

            <button
              onClick={() => setView("operations")}
              className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg transition hover:-translate-y-0.5 hover:border-emerald-500/50 hover:bg-slate-900"
            >
              <div>
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Step 03
                </span>
                <h2 className="mt-2 text-xl font-bold text-white group-hover:text-emerald-300">
                  Operations & Defense
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  Run autonomous Groq AI routines, test Prompt Injection
                  circuit-breakers, inspect live Pollar MCP payloads, and audit telemetry.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between font-mono text-xs text-emerald-300">
                <span>{events.length} live audit events</span>
                <span className="transition group-hover:translate-x-1">→</span>
              </div>
            </button>
          </div>
        </div>
      </main>
    );
  }

  // ── INNER VIEWS (SHARED TOP NAVIGATION) ────────────────────────────
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900/95 px-6 py-3.5 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setView("home")}
              className="text-xl font-extrabold tracking-tight text-white hover:opacity-90"
            >
              Block<span className="text-cyan-400">Auth</span>
            </button>

            <nav className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-slate-950/70 p-1 text-xs font-semibold">
              <button
                onClick={() => setView("wallet")}
                className={`rounded-md px-3 py-1.5 transition ${
                  view === "wallet"
                    ? "bg-violet-600/30 text-violet-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                1. Connect Wallet
              </button>
              <button
                onClick={() => setView("policy")}
                className={`rounded-md px-3 py-1.5 transition ${
                  view === "policy"
                    ? "bg-cyan-600/30 text-cyan-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                2. Define Policy
              </button>
              <button
                onClick={() => setView("operations")}
                className={`rounded-md px-3 py-1.5 transition ${
                  view === "operations"
                    ? "bg-emerald-600/30 text-emerald-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                3. Operations & Defense
              </button>
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
              ● Devnet {health?.slot ? `#${health.slot}` : ""}
            </span>
            <PhantomWalletButton
              walletAddress={ownerWallet}
              onWalletChange={setOwnerWallet}
            />
          </div>
        </div>
      </header>

      {error && (
        <div className="mx-auto mt-4 max-w-7xl px-6">
          <div className="rounded-lg border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        </div>
      )}

      {/* VIEW 1: CONNECT WALLET */}
      {view === "wallet" && (
        <div className="mx-auto max-w-4xl space-y-6 p-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-violet-400">
              Step 01 · Owner Authentication
            </p>
            <h2 className="mt-1 text-2xl font-bold text-white">
              Connect Wallet & Agent Identity
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
              <h3 className="text-lg font-bold text-white">
                Owner Wallet (Phantom)
              </h3>
              <p className="mt-2 text-sm text-slate-400">
                Connect Phantom to cryptographically sign emergency Kill-Switch
                actions as the policy owner. Without a browser wallet, BlockAuth
                automatically uses the configured Devnet Demo Signer.
              </p>
              <div className="mt-5">
                <PhantomWalletButton
                  walletAddress={ownerWallet}
                  onWalletChange={setOwnerWallet}
                />
              </div>
              <p className="mt-4 font-mono text-xs text-slate-400">
                Mode:{" "}
                <span className="text-slate-200">
                  {ownerWallet
                    ? "Phantom Owner Signature Active"
                    : "Devnet Demo Signer Fallback"}
                </span>
              </p>
            </section>

            <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
              <h3 className="text-lg font-bold text-white">
                On-Chain Agent Identity
              </h3>
              <div className="mt-4 space-y-3 font-mono text-xs">
                <div>
                  <span className="text-slate-400">Agent ID:</span>
                  <p className="text-sm font-bold text-white">treasury-bot-01</p>
                </div>
                <div>
                  <span className="text-slate-400">Owner Pubkey:</span>
                  <p className="truncate text-slate-200">{ownerPubkey || "Loading..."}</p>
                </div>
                <div>
                  <span className="text-slate-400">Agent Pubkey:</span>
                  <p className="truncate text-slate-200">{agentPubkey || "Loading..."}</p>
                </div>
                <div>
                  <span className="text-slate-400">Policy PDA:</span>
                  <p className="truncate text-cyan-300">{pda || "Loading..."}</p>
                </div>
              </div>
              {pdaExplorerUrl && (
                <a
                  href={pdaExplorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 inline-block text-xs text-cyan-400 underline hover:text-cyan-300"
                >
                  Inspect Policy PDA on Solana Explorer ↗
                </a>
              )}
            </section>
          </div>

          <div className="flex justify-end">
            <button
              onClick={() => setView("policy")}
              className="rounded-lg bg-cyan-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-500"
            >
              Next: Define Policy →
            </button>
          </div>
        </div>
      )}

      {/* VIEW 2: DEFINE POLICY */}
      {view === "policy" && (
        <div className="mx-auto max-w-5xl space-y-6 p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-wider text-cyan-400">
                Step 02 · On-Chain Guardrails
              </p>
              <h2 className="mt-1 text-2xl font-bold text-white">
                Define Policy & Kill-Switch Controls
              </h2>
            </div>
            <button
              onClick={() => setView("operations")}
              className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-500"
            >
              Next: Operations & Defense →
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <ControlPlane
                health={health}
                policy={policy}
                ownerWallet={ownerWallet}
                onActionComplete={refreshAll}
              />
            </div>

            <aside className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg lg:col-span-5">
              <h3 className="text-base font-bold text-white">
                Defense-in-Depth Enforcement
              </h3>
              <ul className="space-y-3 text-sm text-slate-300">
                <li className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <span className="font-semibold text-cyan-300">Spend Caps:</span>{" "}
                  Every x402 and Pollar payment is verified against the on-chain
                  per-tx and 24h USDC ceilings.
                </li>
                <li className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <span className="font-semibold text-emerald-300">Scope Bitmask:</span>{" "}
                  Read and payment scopes are allowed; destructive actions like{" "}
                  <span className="font-mono text-red-300">MCP_WRITE</span> are
                  rejected with HTTP 403.
                </li>
                <li className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <span className="font-semibold text-amber-300">Auto Circuit-Breaker:</span>{" "}
                  Meta Llama Prompt Guard 2 freezes the PDA on Solana Devnet the
                  moment a prompt injection is detected.
                </li>
              </ul>
            </aside>
          </div>
        </div>
      )}

      {/* VIEW 3: OPERATIONS & DEFENSE */}
      {view === "operations" && (
        <div className="mx-auto max-w-7xl space-y-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/80 px-5 py-3.5 shadow">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <span className="font-bold text-white">treasury-bot-01</span>
              <span className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold ${statusBadge}`}>
                ● {statusLabel}
              </span>
              <span className="font-mono text-xs text-slate-300">
                24h Spend: ${formatUsdc(p.spentToday ?? p.dailySpent ?? 0)} / ${formatUsdc(p.dailyLimit ?? p.maxDailyAmount ?? 20_000_000)} USDC
              </span>
              <span className="font-mono text-xs text-slate-400">
                Nonce: {p.txCount ?? p.nonce ?? 0}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleQuickKill}
                disabled={quickLoading !== null}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {quickLoading === "kill" ? "REVOKING..." : "🛑 KILL-SWITCH"}
              </button>
              <button
                onClick={handleQuickReset}
                disabled={quickLoading !== null}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                {quickLoading === "reset" ? "RESETTING..." : "↻ RESET"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <AttackSimulator onActionComplete={refreshAll} />
            </div>
            <div className="space-y-6 lg:col-span-7">
              <AgentArena onActionComplete={refreshAll} />
              <EventTelemetry events={events} />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
