{events.map((ev, idx) => {
              const time = ev.timestamp
                ? new Date(ev.timestamp).toLocaleTimeString()
                : "--:--:--";
              const label =
                ev.decision ||
                ev.outcome ||
                ev.status ||
                (ev.allowed === true ? "ALLOW" : "DENY");
              return (
                <tr key={ev.id || idx} className="hover:bg-slate-800/40">
                  <td className="py-2 pr-3 text-slate-400">{time}</td>
                  <td className="py-2 pr-3">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-cyan-300">
                      {ev.channel || ev.rail || "sys"}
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
                    {ev.reason || "OK"}{" "}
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