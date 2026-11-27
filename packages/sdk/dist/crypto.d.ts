import type { Keypair } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import type { SignedAgentHeaders } from "./types.js";
export declare function sha256Bytes(input: string | Uint8Array): Uint8Array;
export declare function sha256Hex(input: string | Uint8Array): string;
export declare function toHex(bytes: Uint8Array): string;
export declare function anchorDiscriminator(namespace: "global" | "account", name: string): Uint8Array;
export interface CanonicalPayloadParams {
    owner: string;
    agent: string;
    method: string;
    path: string;
    amount: bigint | number | string;
    scope: number;
    slot: bigint | number | string;
    nonce: bigint | number | string;
    bodyHash: string;
}
export declare function buildCanonicalPayload(params: CanonicalPayloadParams): string;
export declare function computeBodyHash(body?: unknown): string;
export interface SignAgentRequestParams {
    owner: PublicKey | string;
    agentKeypair: Keypair;
    method: string;
    path: string;
    amount: bigint | number;
    scope: number;
    slot: bigint | number;
    nonce: bigint | number;
    body?: unknown;
}
export declare function signAgentRequest(params: SignAgentRequestParams): {
    headers: SignedAgentHeaders;
    payload: string;
    actionHash: Uint8Array;
};
export interface VerifySignatureParams {
    headers: Record<string, string | string[] | undefined>;
    method: string;
    path: string;
    amount: bigint | number;
    scope: number;
    body?: unknown;
}
export declare function extractBlockAuthHeaders(headers: Record<string, string | string[] | undefined>): SignedAgentHeaders | null;
export declare function verifyAgentSignature(params: VerifySignatureParams): {
    ok: boolean;
    owner?: PublicKey;
    agent?: PublicKey;
    submittedSlot?: bigint;
    nonce?: bigint;
    actionHash?: Uint8Array;
    reason?: string;
};
