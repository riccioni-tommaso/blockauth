import {
  LAMPORTS_PER_SOL,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  SCOPES,
  buildRegisterAgentIx,
  buildUpdatePolicyIx,
  deriveAgentPolicyPda,
  fetchAgentPolicy,
  serializePolicyState,
} from "@blockauth/sdk";
import { CONFIG, connection, loadDemoActors } from "./config.js";

const DEFAULT_MAX_PER_TX = 5_000_000n; // 5.00 USDC (6 decimals)
const DEFAULT_DAILY_LIMIT = 20_000_000n; // 20.00 USDC (6 decimals)
const DEFAULT_SCOPES = SCOPES.X402_PAY | SCOPES.POLLAR_PAY | SCOPES.MCP_READ;

async function ensureFunded(
  pubkey: ReturnType<typeof loadDemoActors>["guardian"]["publicKey"],
  owner: ReturnType<typeof loadDemoActors>["owner"]
) {
  const balance = await connection.getBalance(pubkey, "confirmed");
  const minBalance = Math.floor(0.05 * LAMPORTS_PER_SOL);
  if (balance >= minBalance) return;

  console.log(`Funding ${pubkey.toBase58()} with 0.08 SOL for tx fees...`);
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: owner.publicKey,
      toPubkey: pubkey,
      lamports: Math.floor(0.08 * LAMPORTS_PER_SOL),
    })
  );
  const sig = await sendAndConfirmTransaction(connection, tx, [owner]);
  console.log(`Funded: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
}

async function main() {
  const { owner, agent, guardian } = loadDemoActors();
  const [pda] = deriveAgentPolicyPda(owner.publicKey, agent.publicKey, CONFIG.programId);

  console.log("=== BlockAuth Devnet Bootstrap ===");
  console.log("RPC:       ", CONFIG.rpcUrl.replace(/api-key=[^&]+/, "api-key=***"));
  console.log("Program ID:", CONFIG.programId.toBase58());
  console.log("Owner:     ", owner.publicKey.toBase58());
  console.log("Agent:     ", agent.publicKey.toBase58());
  console.log("Guardian:  ", guardian.publicKey.toBase58());
  console.log("Policy PDA:", pda.toBase58());

  await ensureFunded(guardian.publicKey, owner);

  const existing = await fetchAgentPolicy(
    connection,
    owner.publicKey,
    agent.publicKey,
    CONFIG.programId
  );

  if (!existing) {
    console.log("\nRegistering AgentPolicy PDA on Solana Devnet...");
    const ix = buildRegisterAgentIx({
      owner: owner.publicKey,
      agent: agent.publicKey,
      guardian: guardian.publicKey,
      agentLabel: "treasury-bot-01",
      maxPerTx: DEFAULT_MAX_PER_TX,
      dailyLimit: DEFAULT_DAILY_LIMIT,
      allowedScopes: DEFAULT_SCOPES,
      programId: CONFIG.programId,
    });
    const sig = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(ix),
      [owner]
    );
    console.log("Registered Tx:", `https://explorer.solana.com/tx/${sig}?cluster=devnet`);
  } else {
    console.log("\nAgentPolicy PDA already exists. Resetting to clean demo defaults...");
    const ix = buildUpdatePolicyIx({
      owner: owner.publicKey,
      agent: agent.publicKey,
      maxPerTx: DEFAULT_MAX_PER_TX,
      dailyLimit: DEFAULT_DAILY_LIMIT,
      allowedScopes: DEFAULT_SCOPES,
      isActive: true,
      resetCircuitBreaker: true,
      programId: CONFIG.programId,
    });
    const sig = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(ix),
      [owner]
    );
    console.log("Reset Tx:", `https://explorer.solana.com/tx/${sig}?cluster=devnet`);
  }

  const live = await fetchAgentPolicy(
    connection,
    owner.publicKey,
    agent.publicKey,
    CONFIG.programId
  );
  if (!live) throw new Error("Failed to fetch AgentPolicy after bootstrap.");

  console.log("\nLive On-Chain AgentPolicy State:");
  console.log(JSON.stringify(serializePolicyState(live), null, 2));
  console.log(
    "\nExplorer PDA:",
    `https://explorer.solana.com/address/${pda.toBase58()}?cluster=devnet`
  );
}

main().catch((err) => {
  console.error("Bootstrap failed:", err);
  process.exit(1);
});
