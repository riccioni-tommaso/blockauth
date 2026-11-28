"use client";

interface EventTelemetryProps {
  events: any[];
}

function decisionBadge(label: string): string {
  const upper = String(label || "").toUpperCase();
  if (upper === "ALLOW") {
    return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
  }
  if (upper === "CIRCUIT_BREAKER") {
    return "border-amber-500/40 bg-amber-500/15 text-amber-300";
  }
  if (upper === "RESET") {
    return "border-cyan-500/40 bg-cyan-500/15 text-cyan-300";
  }
  return "border-red-500/40 bg-red-500/15 text-red-300";
}

export default function EventTelemetry({ events }: EventTelemetryProps) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Real-Time On-Chain & Gateway Feed
          </p>
          <h2 className="text-lg font-bold text-white">Live Audit Telemetry</h2>
        </div>
        <span className="font-mono text-xs text-slate-400">
          {events.length} events
        </span>
      </div>

      <div className="mt-3 max-h-80 overflow-x-auto overflow-y-auto">
        {events.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            No telemetry events yet. Trigger a payment, attack, or AI agent prompt
            to see live audit entries.
          </p>
        ) : (
          <table className="w-full text-left font-mono text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Rail / Action</th>
                <th className="py-2 pr-3">Decision</th>
                <th className="py-2 pr-3">Reason</th>
                <th className="py-2 text-right">Proof</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {events.map((ev, idx) => {
                const time = ev.timestamp
                  ? new Date(ev.timestamp).toLocaleTimeString()
                  : "--:--:--";
                const label =
                  ev.status ||
                  ev.decision ||
                  ev.outcome ||
                  (ev.allowed === true ? "ALLOW" : "DENY");
                return (
                  <tr key={ev.id || idx} className="hover:bg-slate-800/40">
                    <td className="py-2 pr-3 text-slate-400">{time}</td>
                    <td className="py-2 pr-3">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-cyan-300">
                        {ev.rail || ev.channel || "sys"}
                      </span>{" "}
                      <span className="text-slate-200">{ev.action}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded border px-2 py-0.5 text-[10px] font-bold ${decisionBadge(
                          label
                        )}`}
                      >
                        {label}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-slate-300">
                      {ev.reasonCode || ev.reason || "OK"}{" "}
                      {ev.latencyMs !== undefined && (
                        <span className="text-slate-500">({ev.latencyMs}ms)</span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {ev.explorerUrl ? (
                        <a
                          href={ev.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-cyan-400 underline hover:text-cyan-300"
                        >
                          Explorer ↗
                        </a>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
