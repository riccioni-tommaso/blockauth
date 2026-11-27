import type { PublicKey } from "@solana/web3.js";
export type BlockAuthDenyCode = "MISSING_HEADERS" | "INVALID_SIGNATURE" | "POLICY_NOT_FOUND" | "AGENT_KILLED" | "CIRCUIT_BREAKER_ACTIVE" | "SCOPE_DENIED" | "STALE_SLOT" | "REPLAY_DETECTED" | "EXCEEDS_PER_TX_LIMIT" | "EXCEEDS_DAILY_LIMIT";
export interface AgentPolicyState {
    pda: PublicKey;
    owner: PublicKey;
    agent: PublicKey;
    guardian: PublicKey;
    agentLabel: string;
    isActive: boolean;
    circuitBroken: boolean;
    maxPerTx: bigint;
    dailyLimit: bigint;
    spentToday: bigint;
    windowStart: bigint;
    allowedScopes: number;
    txCount: bigint;
    lastVerifiedSlot: bigint;
    lastActionHash: Uint8Array;
    bump: number;
}
export interface SerializedAgentPolicy {
    pda: string;
    owner: string;
    agent: string;
    guardian: string;
    agentLabel: string;
    isActive: boolean;
    circuitBroken: boolean;
    maxPerTx: string;
    dailyLimit: string;
    spentToday: string;
    windowStart: string;
    allowedScopes: number;
    allowedScopeNames: string[];
    txCount: string;
    lastVerifiedSlot: string;
    lastActionHashHex: string;
    bump: number;
}
export interface SignedAgentHeaders {
    "x-blockauth-owner": string;
    "x-blockauth-agent": string;
    "x-blockauth-slot": string;
    "x-blockauth-nonce": string;
    "x-blockauth-signature": string;
}
export interface VerificationAllowed {
    allowed: true;
    policy: AgentPolicyState;
    currentSlot: bigint;
    submittedSlot: bigint;
    nonce: bigint;
    actionHash: Uint8Array;
    latencyMs: number;
}
export interface VerificationDenied {
    allowed: false;
    code: BlockAuthDenyCode;
    reason: string;
    currentSlot?: bigint;
    policy?: AgentPolicyState;
    latencyMs: number;
}
export type VerificationResult = VerificationAllowed | VerificationDenied;
