import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { BLOCKAUTH_PROGRAM_ID } from "@blockauth/sdk";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../../..");

dotenv.config({ path: path.join(REPO_ROOT, ".env.local") });

const rawRpc = process.env.SOLANA_RPC_URL?.trim() || "https://api.devnet.solana.com";
if (rawRpc.includes("mainnet")) {
  throw new Error(
    `SAFETY ABORT: SOLANA_RPC_URL points to mainnet (${rawRpc}). Switch .env.local to Devnet!`
  );
}

export const CONFIG = {
  port: Number(process.env.MERCHANT_API_PORT || 4000),
  rpcUrl: rawRpc,
  programId: new PublicKey(
    process.env.NEXT_PUBLIC_BLOCKAUTH_PROGRAM_ID?.trim() ||
      BLOCKAUTH_PROGRAM_ID.toBase58()
  ),
  x402FacilitatorUrl:
    process.env.X402_FACILITATOR_URL?.trim() || "https://x402.org/facilitator",
  x402Network:
    process.env.X402_NETWORK?.trim() || "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  usdcDevnetMint:
    process.env.USDC_DEVNET_MINT?.trim() ||
    "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  pollarAppId: process.env.POLLAR_APP_ID?.trim() || "",
  pollarPublishableKey:
    process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY?.trim() || "",
  pollarSecretKey: process.env.POLLAR_SECRET_KEY?.trim() || "",
  pollarMcpToken: process.env.POLLAR_MCP_TOKEN?.trim() || "",
  pollarMcpUrl: "https://mcp.api.pollar.xyz/mcp",
  pollarServerApiUrl: "https://server.api.pollar.xyz",
  groqApiKey: process.env.GROQ_API_KEY?.trim() || "",
  groqChatModel: process.env.GROQ_CHAT_MODEL?.trim() || "openai/gpt-oss-20b",
  groqGuardModel:
    process.env.GROQ_GUARD_MODEL?.trim() || "meta-llama/llama-prompt-guard-2-86m",
} as const;

export const connection = new Connection(CONFIG.rpcUrl, "confirmed");

export function loadKeypairFile(filePath: string): Keypair {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

export function loadOrCreateKeypair(name: string): Keypair {
  const keysDir = path.join(REPO_ROOT, "keys");
  fs.mkdirSync(keysDir, { recursive: true });
  const filePath = path.join(keysDir, `${name}.keypair.json`);
  if (fs.existsSync(filePath)) {
    return loadKeypairFile(filePath);
  }
  const kp = Keypair.generate();
  fs.writeFileSync(filePath, JSON.stringify(Array.from(kp.secretKey)), {
    mode: 0o600,
  });
  return kp;
}

export function loadDemoActors(): {
  owner: Keypair;
  agent: Keypair;
  guardian: Keypair;
} {
  const defaultWallet = path.join(os.homedir(), ".config/solana/id.json");
  const owner = loadKeypairFile(process.env.SOLANA_OWNER_KEYPAIR || defaultWallet);
  const agent = loadOrCreateKeypair("demo-agent");
  const guardian = loadOrCreateKeypair("demo-guardian");
  return { owner, agent, guardian };
}
