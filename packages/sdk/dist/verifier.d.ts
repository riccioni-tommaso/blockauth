import type { Connection, PublicKey } from "@solana/web3.js";
import type { VerificationResult } from "./types.js";
export interface VerifyOnChainParams {
    connection: Connection;
    headers: Record<string, string | string[] | undefined>;
    method: string;
    path: string;
    amount: bigint | number;
    scope: number;
    body?: unknown;
    programId?: PublicKey;
}
export declare function verifyAgentRequestOnChain(params: VerifyOnChainParams): Promise<VerificationResult>;
