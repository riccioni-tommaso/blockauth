import type { Connection } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import {
  AGENT_POLICY_SEED,
  BLOCKAUTH_PROGRAM_ID,
  decodeScopes,
} from "./constants.js";
import { anchorDiscriminator, toHex } from "./crypto.js";
import type { AgentPolicyState, SerializedAgentPolicy } from "./types.js";

const decoder = new TextDecoder();
const AGENT_POLICY_DISCRIMINATOR = anchorDiscriminator("account", "AgentPolicy");

export function deriveAgentPolicyPda(
  owner: PublicKey,
  agent: PublicKey,
  programId: PublicKey = BLOCKAUTH_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(AGENT_POLICY_SEED), owner.toBuffer(), agent.toBuffer()],
    programId
  );
}

export function decodeAgentPolicy(
  pda: PublicKey,
  rawData: Uint8Array
): AgentPolicyState {
  if (rawData.length < 8 + 32 * 3 + 4) {
    throw new Error("Account data too short for AgentPolicy.");
  }

  for (let i = 0; i < 8; i++) {
    if (rawData[i] !== AGENT_POLICY_DISCRIMINATOR[i]) {
      throw new Error("Invalid AgentPolicy account discriminator.");
    }
  }

  const view = new DataView(rawData.buffer, rawData.byteOffset, rawData.byteLength);
  let offset = 8;

  const owner = new PublicKey(rawData.subarray(offset, offset + 32));
  offset += 32;

  const agent = new PublicKey(rawData.subarray(offset, offset + 32));
  offset += 32;

  const guardian = new PublicKey(rawData.subarray(offset, offset + 32));
  offset += 32;

  const labelLen = view.getUint32(offset, true);
  offset += 4;
  const agentLabel = decoder.decode(rawData.subarray(offset, offset + labelLen));
  offset += labelLen;

  const isActive = rawData[offset] === 1;
  offset += 1;

  const circuitBroken = rawData[offset] === 1;
  offset += 1;

  const maxPerTx = view.getBigUint64(offset, true);
  offset += 8;

  const dailyLimit = view.getBigUint64(offset, true);
  offset += 8;

  const spentToday = view.getBigUint64(offset, true);
  offset += 8;

  const windowStart = view.getBigInt64(offset, true);
  offset += 8;

  const allowedScopes = view.getUint32(offset, true);
  offset += 4;

  const txCount = view.getBigUint64(offset, true);
  offset += 8;

  const lastVerifiedSlot = view.getBigUint64(offset, true);
  offset += 8;

  const lastActionHash = rawData.slice(offset, offset + 32);
  offset += 32;

  const bump = rawData[offset];

  return {
    pda,
    owner,
    agent,
    guardian,
    agentLabel,
    isActive,
    circuitBroken,
    maxPerTx,
    dailyLimit,
    spentToday,
    windowStart,
    allowedScopes,
    txCount,
    lastVerifiedSlot,
    lastActionHash,
    bump,
  };
}

export async function fetchAgentPolicy(
  connection: Connection,
  owner: PublicKey,
  agent: PublicKey,
  programId: PublicKey = BLOCKAUTH_PROGRAM_ID
): Promise<AgentPolicyState | null> {
  const [pda] = deriveAgentPolicyPda(owner, agent, programId);
  const info = await connection.getAccountInfo(pda, "confirmed");
  if (!info) return null;
  return decodeAgentPolicy(pda, info.data);
}

export function serializePolicyState(policy: AgentPolicyState): SerializedAgentPolicy {
  return {
    pda: policy.pda.toBase58(),
    owner: policy.owner.toBase58(),
    agent: policy.agent.toBase58(),
    guardian: policy.guardian.toBase58(),
    agentLabel: policy.agentLabel,
    isActive: policy.isActive,
    circuitBroken: policy.circuitBroken,
    maxPerTx: policy.maxPerTx.toString(),
    dailyLimit: policy.dailyLimit.toString(),
    spentToday: policy.spentToday.toString(),
    windowStart: policy.windowStart.toString(),
    allowedScopes: policy.allowedScopes,
    allowedScopeNames: decodeScopes(policy.allowedScopes),
    txCount: policy.txCount.toString(),
    lastVerifiedSlot: policy.lastVerifiedSlot.toString(),
    lastActionHashHex: toHex(policy.lastActionHash),
    bump: policy.bump,
  };
}
