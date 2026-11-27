import { BLOCKAUTH_PROGRAM_ID, MAX_SLOT_DRIFT, SECONDS_PER_DAY, } from "./constants.js";
import { extractBlockAuthHeaders, verifyAgentSignature } from "./crypto.js";
import { decodeAgentPolicy, deriveAgentPolicyPda } from "./pda.js";
export async function verifyAgentRequestOnChain(params) {
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    if (!extractBlockAuthHeaders(params.headers)) {
        return {
            allowed: false,
            code: "MISSING_HEADERS",
            reason: "Missing required x-blockauth-* headers.",
            latencyMs: elapsed(),
        };
    }
    const sigCheck = verifyAgentSignature({
        headers: params.headers,
        method: params.method,
        path: params.path,
        amount: params.amount,
        scope: params.scope,
        body: params.body,
    });
    if (!sigCheck.ok ||
        !sigCheck.owner ||
        !sigCheck.agent ||
        sigCheck.submittedSlot === undefined ||
        sigCheck.nonce === undefined ||
        !sigCheck.actionHash) {
        return {
            allowed: false,
            code: "INVALID_SIGNATURE",
            reason: sigCheck.reason ?? "Invalid Ed25519 signature.",
            latencyMs: elapsed(),
        };
    }
    const programId = params.programId ?? BLOCKAUTH_PROGRAM_ID;
    const [pda] = deriveAgentPolicyPda(sigCheck.owner, sigCheck.agent, programId);
    const [accountInfo, currentSlotNum] = await Promise.all([
        params.connection.getAccountInfo(pda, "confirmed"),
        params.connection.getSlot("confirmed"),
    ]);
    const currentSlot = BigInt(currentSlotNum);
    if (!accountInfo) {
        return {
            allowed: false,
            code: "POLICY_NOT_FOUND",
            reason: `AgentPolicy PDA ${pda.toBase58()} not found on Solana.`,
            currentSlot,
            latencyMs: elapsed(),
        };
    }
    const policy = decodeAgentPolicy(pda, accountInfo.data);
    if (policy.circuitBroken) {
        return {
            allowed: false,
            code: "CIRCUIT_BREAKER_ACTIVE",
            reason: "Autonomous circuit-breaker tripped. Owner reset required.",
            currentSlot,
            policy,
            latencyMs: elapsed(),
        };
    }
    if (!policy.isActive) {
        return {
            allowed: false,
            code: "AGENT_KILLED",
            reason: "Agent policy is inactive (Kill-Switch active).",
            currentSlot,
            policy,
            latencyMs: elapsed(),
        };
    }
    if (params.scope === 0 ||
        (policy.allowedScopes & params.scope) !== params.scope) {
        return {
            allowed: false,
            code: "SCOPE_DENIED",
            reason: `Requested scope ${params.scope} is not allowed by policy mask ${policy.allowedScopes}.`,
            currentSlot,
            policy,
            latencyMs: elapsed(),
        };
    }
    if (sigCheck.nonce !== policy.txCount) {
        return {
            allowed: false,
            code: "REPLAY_DETECTED",
            reason: `Expected nonce ${policy.txCount}, received ${sigCheck.nonce}.`,
            currentSlot,
            policy,
            latencyMs: elapsed(),
        };
    }
    const slotDrift = currentSlot - sigCheck.submittedSlot;
    if (sigCheck.submittedSlot > currentSlot || slotDrift > MAX_SLOT_DRIFT) {
        return {
            allowed: false,
            code: "STALE_SLOT",
            reason: `Submitted slot ${sigCheck.submittedSlot} outside drift window from current slot ${currentSlot}.`,
            currentSlot,
            policy,
            latencyMs: elapsed(),
        };
    }
    const amount = BigInt(params.amount);
    if (amount > policy.maxPerTx) {
        return {
            allowed: false,
            code: "EXCEEDS_PER_TX_LIMIT",
            reason: `Amount ${amount} exceeds max_per_tx ${policy.maxPerTx}.`,
            currentSlot,
            policy,
            latencyMs: elapsed(),
        };
    }
    const nowUnix = BigInt(Math.floor(Date.now() / 1000));
    const effectiveSpentToday = nowUnix - policy.windowStart >= SECONDS_PER_DAY ? 0n : policy.spentToday;
    if (effectiveSpentToday + amount > policy.dailyLimit) {
        return {
            allowed: false,
            code: "EXCEEDS_DAILY_LIMIT",
            reason: `Projected spend ${effectiveSpentToday + amount} exceeds daily_limit ${policy.dailyLimit}.`,
            currentSlot,
            policy,
            latencyMs: elapsed(),
        };
    }
    return {
        allowed: true,
        policy,
        currentSlot,
        submittedSlot: sigCheck.submittedSlot,
        nonce: sigCheck.nonce,
        actionHash: sigCheck.actionHash,
        latencyMs: elapsed(),
    };
}
