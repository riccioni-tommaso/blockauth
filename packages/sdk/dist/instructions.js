import { SystemProgram, TransactionInstruction, } from "@solana/web3.js";
import { BLOCKAUTH_PROGRAM_ID } from "./constants.js";
import { anchorDiscriminator } from "./crypto.js";
import { deriveAgentPolicyPda } from "./pda.js";
const encoder = new TextEncoder();
function concatBytes(...chunks) {
    const total = chunks.reduce((acc, c) => acc + c.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
        out.set(c, offset);
        offset += c.length;
    }
    return Buffer.from(out);
}
function u8(val) {
    return new Uint8Array([val & 0xff]);
}
function u32le(val) {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, val, true);
    return out;
}
function u64le(val) {
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigUint64(0, BigInt(val), true);
    return out;
}
function borshString(str) {
    const bytes = encoder.encode(str);
    return concatBytes(u32le(bytes.length), bytes);
}
export function buildRegisterAgentIx(params) {
    const programId = params.programId ?? BLOCKAUTH_PROGRAM_ID;
    const [policyPda] = deriveAgentPolicyPda(params.owner, params.agent, programId);
    const data = concatBytes(anchorDiscriminator("global", "register_agent"), borshString(params.agentLabel), params.guardian.toBytes(), u64le(params.maxPerTx), u64le(params.dailyLimit), u32le(params.allowedScopes));
    return new TransactionInstruction({
        programId,
        keys: [
            { pubkey: params.owner, isSigner: true, isWritable: true },
            { pubkey: params.agent, isSigner: false, isWritable: false },
            { pubkey: policyPda, isSigner: false, isWritable: true },
            { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        ],
        data,
    });
}
export function buildUpdatePolicyIx(params) {
    const programId = params.programId ?? BLOCKAUTH_PROGRAM_ID;
    const [policyPda] = deriveAgentPolicyPda(params.owner, params.agent, programId);
    const data = concatBytes(anchorDiscriminator("global", "update_policy"), u64le(params.maxPerTx), u64le(params.dailyLimit), u32le(params.allowedScopes), u8(params.isActive ? 1 : 0), u8(params.resetCircuitBreaker ? 1 : 0));
    return new TransactionInstruction({
        programId,
        keys: [
            { pubkey: params.owner, isSigner: true, isWritable: false },
            { pubkey: policyPda, isSigner: false, isWritable: true },
        ],
        data,
    });
}
export function buildKillAgentIx(params) {
    const programId = params.programId ?? BLOCKAUTH_PROGRAM_ID;
    const [policyPda] = deriveAgentPolicyPda(params.owner, params.agent, programId);
    return new TransactionInstruction({
        programId,
        keys: [
            { pubkey: params.owner, isSigner: true, isWritable: false },
            { pubkey: policyPda, isSigner: false, isWritable: true },
        ],
        data: concatBytes(anchorDiscriminator("global", "kill_agent")),
    });
}
export function buildTriggerCircuitBreakerIx(params) {
    const programId = params.programId ?? BLOCKAUTH_PROGRAM_ID;
    const [policyPda] = deriveAgentPolicyPda(params.owner, params.agent, programId);
    const data = concatBytes(anchorDiscriminator("global", "trigger_circuit_breaker"), u8(params.reasonCode));
    return new TransactionInstruction({
        programId,
        keys: [
            { pubkey: params.authority, isSigner: true, isWritable: false },
            { pubkey: policyPda, isSigner: false, isWritable: true },
        ],
        data,
    });
}
export function buildRecordAuthorizedSpendIx(params) {
    if (params.actionHash.length !== 32) {
        throw new Error("actionHash must be exactly 32 bytes.");
    }
    const programId = params.programId ?? BLOCKAUTH_PROGRAM_ID;
    const [policyPda] = deriveAgentPolicyPda(params.owner, params.agent, programId);
    const data = concatBytes(anchorDiscriminator("global", "record_authorized_spend"), u64le(params.amount), u32le(params.requiredScope), u64le(params.submittedSlot), u64le(params.expectedNonce), params.actionHash);
    return new TransactionInstruction({
        programId,
        keys: [
            { pubkey: params.authority, isSigner: true, isWritable: false },
            { pubkey: policyPda, isSigner: false, isWritable: true },
        ],
        data,
    });
}
