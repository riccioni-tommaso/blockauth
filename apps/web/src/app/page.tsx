"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchEvents, fetchHealth, fetchPolicy } from "@/lib/api";
import ControlPlane from "@/components/ControlPlane";
import AgentArena from "@/components/AgentArena";
import AttackSimulator from "@/components/AttackSimulator";
import EventTelemetry from "@/components/EventTelemetry";
import PhantomWalletButton from "@/components/PhantomWalletButton";

export default function BlockAuthDashboard() {
  const [health, setHealth] = useState<any>(null);
  const [policy, setPolicy] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ownerWallet, setOwnerWallet] = useState<string | null>(null);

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

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/90 px-6 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              Block<span className="text-cyan-400">Auth</span>{" "}
              <span className="text-sm font-normal text-slate-400">
                | Zero-Trust Agentic Security Control Plane
              </span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-emerald-300">
              ● Solana Devnet {health?.slot ? `#${health.slot}` : ""}
            </span>
            <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-cyan-300">
              Pollar MCP {pollarLive ? "LIVE" : "READY"}
            </span>
            <span className="rounded-full border border-purple-500/30 bg-purple-500/10 px-3 py-1 text-purple-300">
              Groq Guard {groqEnabled ? "ON" : "READY"}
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

      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 p-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <ControlPlane
            health={health}
            policy={policy}
            ownerWallet={ownerWallet}
            onActionComplete={refreshAll}
          />
          <AttackSimulator onActionComplete={refreshAll} />
        </div>

        <div className="space-y-6 lg:col-span-7">
          <AgentArena onActionComplete={refreshAll} />
          <EventTelemetry events={events} />
        </div>
      </div>
    </main>
  );
}
