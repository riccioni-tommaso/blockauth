import crypto from "node:crypto";

export type EventRail = "x402" | "pollar" | "mcp" | "agent" | "control";
export type EventStatus =
  | "ALLOW"
  | "DENY"
  | "KILL"
  | "CIRCUIT_BREAKER"
  | "RESET"
  | "PAYMENT_REQUIRED";

export interface TelemetryEvent {
  id: string;
  timestamp: string;
  rail: EventRail;
  action: string;
  status: EventStatus;
  reasonCode: string;
  reason?: string;
  amount?: string;
  scope?: number;
  txSignature?: string;
  explorerUrl?: string;
  slot?: string;
  latencyMs?: number;
}

const MAX_EVENTS = 200;
const events: TelemetryEvent[] = [];

export function recordEvent(
  input: Omit<TelemetryEvent, "id" | "timestamp">
): TelemetryEvent {
  const evt: TelemetryEvent = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...input,
  };
  events.unshift(evt);
  if (events.length > MAX_EVENTS) {
    events.length = MAX_EVENTS;
  }
  return evt;
}

export function listEvents(limit = 50): TelemetryEvent[] {
  return events.slice(0, Math.max(1, Math.min(limit, MAX_EVENTS)));
}

export function explorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}
