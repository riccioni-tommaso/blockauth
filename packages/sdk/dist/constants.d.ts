import { PublicKey } from "@solana/web3.js";
export declare const BLOCKAUTH_PROGRAM_ID: PublicKey;
export declare const AGENT_POLICY_SEED = "agent_policy";
export declare const SCOPES: {
    readonly X402_PAY: number;
    readonly POLLAR_PAY: number;
    readonly MCP_READ: number;
    readonly MCP_WRITE: number;
};
export declare const ALL_SCOPES: number;
export declare const SCOPE_NAMES: Record<number, string>;
export declare const MAX_SLOT_DRIFT = 150n;
export declare const SECONDS_PER_DAY = 86400n;
export declare const BLOCKAUTH_HEADERS: {
    readonly OWNER: "x-blockauth-owner";
    readonly AGENT: "x-blockauth-agent";
    readonly SLOT: "x-blockauth-slot";
    readonly NONCE: "x-blockauth-nonce";
    readonly SIGNATURE: "x-blockauth-signature";
};
export declare function decodeScopes(mask: number): string[];
