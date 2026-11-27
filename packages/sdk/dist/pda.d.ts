import type { Connection } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import type { AgentPolicyState, SerializedAgentPolicy } from "./types.js";
export declare function deriveAgentPolicyPda(owner: PublicKey, agent: PublicKey, programId?: PublicKey): [PublicKey, number];
export declare function decodeAgentPolicy(pda: PublicKey, rawData: Uint8Array): AgentPolicyState;
export declare function fetchAgentPolicy(connection: Connection, owner: PublicKey, agent: PublicKey, programId?: PublicKey): Promise<AgentPolicyState | null>;
export declare function serializePolicyState(policy: AgentPolicyState): SerializedAgentPolicy;
