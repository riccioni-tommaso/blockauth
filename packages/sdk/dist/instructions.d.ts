import { PublicKey, TransactionInstruction } from "@solana/web3.js";
export declare function buildRegisterAgentIx(params: {
    owner: PublicKey;
    agent: PublicKey;
    guardian: PublicKey;
    agentLabel: string;
    maxPerTx: bigint | number;
    dailyLimit: bigint | number;
    allowedScopes: number;
    programId?: PublicKey;
}): TransactionInstruction;
export declare function buildUpdatePolicyIx(params: {
    owner: PublicKey;
    agent: PublicKey;
    maxPerTx: bigint | number;
    dailyLimit: bigint | number;
    allowedScopes: number;
    isActive: boolean;
    resetCircuitBreaker: boolean;
    programId?: PublicKey;
}): TransactionInstruction;
export declare function buildKillAgentIx(params: {
    owner: PublicKey;
    agent: PublicKey;
    programId?: PublicKey;
}): TransactionInstruction;
export declare function buildTriggerCircuitBreakerIx(params: {
    authority: PublicKey;
    owner: PublicKey;
    agent: PublicKey;
    reasonCode: number;
    programId?: PublicKey;
}): TransactionInstruction;
export declare function buildRecordAuthorizedSpendIx(params: {
    authority: PublicKey;
    owner: PublicKey;
    agent: PublicKey;
    amount: bigint | number;
    requiredScope: number;
    submittedSlot: bigint | number;
    expectedNonce: bigint | number;
    actionHash: Uint8Array;
    programId?: PublicKey;
}): TransactionInstruction;
