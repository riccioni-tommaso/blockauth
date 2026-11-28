const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/health`, { cache: "no-store" });
  if (!res.ok) throw new Error("Backend offline");
  return res.json();
}

export async function fetchPolicy(owner: string, agent: string) {
  const res = await fetch(`${API_BASE}/api/policy/${owner}/${agent}`, {
    cache: "no-store",
  });
  return res.json();
}

export async function fetchEvents(limit = 30) {
  const res = await fetch(`${API_BASE}/api/events?limit=${limit}`, {
    cache: "no-store",
  });
  return res.json();
}

export async function triggerKillSwitch() {
  const res = await fetch(`${API_BASE}/api/owner/kill`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  return res.json();
}

export async function resetAgent() {
  const res = await fetch(`${API_BASE}/api/owner/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  return res.json();
}

export async function sendAgentChat(payload: {
  prompt: string;
  autoTripGuardian?: boolean;
  bypassPromptGuard?: boolean;
}) {
  const res = await fetch(`${API_BASE}/api/agent/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { status: res.status, data: await res.json() };
}

export async function executeSignedDemoAction(
  endpoint: string,
  bodyPayload: Record<string, unknown>,
  overrideNonce?: string
) {
  const { scope, ...requestBody } = bodyPayload;

  const signRes = await fetch(`${API_BASE}/api/demo/sign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      method: "POST",
      path: endpoint,
      amountAtomic: String(requestBody.amountAtomic ?? "0"),
      scope: Number(scope ?? 1),
      body: requestBody,
      ...(overrideNonce !== undefined ? { overrideNonce } : {}),
    }),
  });
  const signData = await signRes.json();

  const execRes = await fetch(`${API_BASE}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(signData.headers || {}),
    },
    body: JSON.stringify(requestBody),
  });

  return { status: execRes.status, data: await execRes.json() };
}
