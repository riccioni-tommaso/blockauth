import { PublicKey } from "@solana/web3.js";
export const BLOCKAUTH_PROGRAM_ID = new PublicKey("FWyDbPyWS2DyGzJhkyqK8aqDBmYsE4PwqBRQksEpMgCN");
export const AGENT_POLICY_SEED = "agent_policy";
export const SCOPES = {
    X402_PAY: 1 << 0,
    POLLAR_PAY: 1 << 1,
    MCP_READ: 1 << 2,
    MCP_WRITE: 1 << 3,
};
export const ALL_SCOPES = SCOPES.X402_PAY | SCOPES.POLLAR_PAY | SCOPES.MCP_READ | SCOPES.MCP_WRITE;
export const SCOPE_NAMES = {
    [SCOPES.X402_PAY]: "X402_PAY",
    [SCOPES.POLLAR_PAY]: "POLLAR_PAY",
    [SCOPES.MCP_READ]: "MCP_READ",
    [SCOPES.MCP_WRITE]: "MCP_WRITE",
};
export const MAX_SLOT_DRIFT = 150n;
export const SECONDS_PER_DAY = 86400n;
export const BLOCKAUTH_HEADERS = {
    OWNER: "x-blockauth-owner",
    AGENT: "x-blockauth-agent",
    SLOT: "x-blockauth-slot",
    NONCE: "x-blockauth-nonce",
    SIGNATURE: "x-blockauth-signature",
};
export function decodeScopes(mask) {
    return Object.entries(SCOPE_NAMES)
        .filter(([bit]) => (mask & Number(bit)) === Number(bit))
        .map(([, name]) => name);
}
