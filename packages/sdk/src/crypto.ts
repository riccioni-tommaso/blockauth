import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import type { Keypair } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { BLOCKAUTH_HEADERS } from "./constants.js";
import type { SignedAgentHeaders } from "./types.js";

const encoder = new TextEncoder();

export function sha256Bytes(input: string | Uint8Array): Uint8Array {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  return sha256(bytes);
}

export function sha256Hex(input: string | Uint8Array): string {
  return bytesToHex(sha256Bytes(input));
}

export function toHex(bytes: Uint8Array): string {
  return bytesToHex(bytes);
}

export function anchorDiscriminator(namespace: "global" | "account", name: string): Uint8Array {
  return sha256Bytes(`${namespace}:${name}`).slice(0, 8);
}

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

export function buildCanonicalPayload(params: CanonicalPayloadParams): string {
  return [
    params.owner,
    params.agent,
    params.method.toUpperCase(),
    params.path,
    BigInt(params.amount).toString(),
    String(params.scope),
    BigInt(params.slot).toString(),
    BigInt(params.nonce).toString(),
    params.bodyHash,
  ].join("|");
}

export function computeBodyHash(body?: unknown): string {
  if (body === undefined || body === null) return sha256Hex("");
  if (typeof body === "string") return sha256Hex(body);
  if (body instanceof Uint8Array) return sha256Hex(body);
  return sha256Hex(JSON.stringify(body));
}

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

export function signAgentRequest(params: SignAgentRequestParams): {
  headers: SignedAgentHeaders;
  payload: string;
  actionHash: Uint8Array;
} {
  const ownerStr =
    typeof params.owner === "string" ? params.owner : params.owner.toBase58();
  const agentStr = params.agentKeypair.publicKey.toBase58();
  const bodyHash = computeBodyHash(params.body);

  const payload = buildCanonicalPayload({
    owner: ownerStr,
    agent: agentStr,
    method: params.method,
    path: params.path,
    amount: params.amount,
    scope: params.scope,
    slot: params.slot,
    nonce: params.nonce,
    bodyHash,
  });

  const payloadBytes = encoder.encode(payload);
  const sigBytes = nacl.sign.detached(payloadBytes, params.agentKeypair.secretKey);
  const actionHash = sha256Bytes(payloadBytes);

  return {
    headers: {
      [BLOCKAUTH_HEADERS.OWNER]: ownerStr,
      [BLOCKAUTH_HEADERS.AGENT]: agentStr,
      [BLOCKAUTH_HEADERS.SLOT]: BigInt(params.slot).toString(),
      [BLOCKAUTH_HEADERS.NONCE]: BigInt(params.nonce).toString(),
      [BLOCKAUTH_HEADERS.SIGNATURE]: bs58.encode(sigBytes),
    },
    payload,
    actionHash,
  };
}

export interface VerifySignatureParams {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  amount: bigint | number;
  scope: number;
  body?: unknown;
}

export function extractBlockAuthHeaders(
  headers: Record<string, string | string[] | undefined>
): SignedAgentHeaders | null {
  const read = (key: string): string | undefined => {
    const val = headers[key] ?? headers[key.toLowerCase()];
    if (Array.isArray(val)) return val[0];
    return val?.trim();
  };

  const owner = read(BLOCKAUTH_HEADERS.OWNER);
  const agent = read(BLOCKAUTH_HEADERS.AGENT);
  const slot = read(BLOCKAUTH_HEADERS.SLOT);
  const nonce = read(BLOCKAUTH_HEADERS.NONCE);
  const signature = read(BLOCKAUTH_HEADERS.SIGNATURE);

  if (!owner || !agent || !slot || !nonce || !signature) return null;

  return {
    "x-blockauth-owner": owner,
    "x-blockauth-agent": agent,
    "x-blockauth-slot": slot,
    "x-blockauth-nonce": nonce,
    "x-blockauth-signature": signature,
  };
}

export function verifyAgentSignature(params: VerifySignatureParams): {
  ok: boolean;
  owner?: PublicKey;
  agent?: PublicKey;
  submittedSlot?: bigint;
  nonce?: bigint;
  actionHash?: Uint8Array;
  reason?: string;
} {
  const extracted = extractBlockAuthHeaders(params.headers);
  if (!extracted) {
    return { ok: false, reason: "Missing one or more x-blockauth-* headers." };
  }

  let owner: PublicKey;
  let agent: PublicKey;
  let submittedSlot: bigint;
  let nonce: bigint;
  let sigBytes: Uint8Array;

  try {
    owner = new PublicKey(extracted["x-blockauth-owner"]);
    agent = new PublicKey(extracted["x-blockauth-agent"]);
    submittedSlot = BigInt(extracted["x-blockauth-slot"]);
    nonce = BigInt(extracted["x-blockauth-nonce"]);
    sigBytes = bs58.decode(extracted["x-blockauth-signature"]);
  } catch {
    return { ok: false, reason: "Malformed BlockAuth header encoding." };
  }

  if (sigBytes.length !== 64) {
    return { ok: false, reason: "Invalid Ed25519 signature length." };
  }

  const bodyHash = computeBodyHash(params.body);
  const payload = buildCanonicalPayload({
    owner: owner.toBase58(),
    agent: agent.toBase58(),
    method: params.method,
    path: params.path,
    amount: params.amount,
    scope: params.scope,
    slot: submittedSlot,
    nonce,
    bodyHash,
  });

  const payloadBytes = encoder.encode(payload);
  const valid = nacl.sign.detached.verify(payloadBytes, sigBytes, agent.toBytes());
  if (!valid) {
    return { ok: false, reason: "Ed25519 signature verification failed." };
  }

  return {
    ok: true,
    owner,
    agent,
    submittedSlot,
    nonce,
    actionHash: sha256Bytes(payloadBytes),
  };
}
