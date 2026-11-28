# BlockAuth — Zero-Trust Policy Manager & Kill-Switch for Autonomous AI Agents on Solana

**BlockAuth** is an on-chain Zero-Trust security layer on **Solana** that enforces hard spending limits, granular capability scopes, replay protection, an autonomous **AI Guardian Circuit-Breaker**, and a sub-second **Owner Kill-Switch** for autonomous AI agents operating across **x402** and **Pollar MCP**.

Built for the **DEV3PACK Solana Hackathon** (Global, AI Agentic, and Pollar tracks).

---

## Live Solana Devnet Deployment (Verifiable On-Chain)

| Component | Address / Proof |
| :--- | :--- |
| **Anchor Program ID** | [`FWyDbPyWS2DyGzJhkyqK8aqDBmYsE4PwqBRQksEpMgCN`](https://explorer.solana.com/address/FWyDbPyWS2DyGzJhkyqK8aqDBmYsE4PwqBRQksEpMgCN?cluster=devnet) |
| **Demo Agent Policy PDA (`treasury-bot-01`)** | [`3TWnxioD9f3m69gKqTEeViYKoCH6x68bmW6arSBce5KW`](https://explorer.solana.com/address/3TWnxioD9f3m69gKqTEeViYKoCH6x68bmW6arSBce5KW?cluster=devnet) |
| **Rail 1 (x402) Authorized Audit Tx** | [`2HBZQ6n...veFyTkW`](https://explorer.solana.com/tx/2HBZQ6n5MYjfqp6bRr6yrauBo796pK11weKEs6NTFab4gauAz2LxPthm1k9khEpy2zLBGH351nMaLUYCgveFyTkW?cluster=devnet) |
| **Rail 2 (Pollar Treasury Pay Live) Audit Tx** | [`4mUJv1L...hPiKFR8`](https://explorer.solana.com/tx/4mUJv1LKwnrtzCpuFQQmCbiR7YPEDCex6TzthCHQRgcLLGEZGgSF82iyZVEr9eWYWgWp5vdmzh7pVVkUGhPiKFR8?cluster=devnet) |
| **Rail 2 (Pollar MCP Live `whoami`) Audit Tx** | [`5XmaUeC...kXWQaED`](https://explorer.solana.com/tx/5XmaUeCBsdSHAsTrqJX5z2aDHgR9xirwM4KgqSSpsDAifssgxXxGzPCQs4ZSjAm1VwEZyWxA4Sf2C5MKrkXWQaED?cluster=devnet) |
| **Autonomous Prompt Guard 2 Circuit-Breaker Tx** | [`4ivx9Zg...he958G`](https://explorer.solana.com/tx/4ivx9ZgxWYdF8662Sie6mH6QDdmGfTbnHARSPNBje4eKnAHaZFdmQAVEzJubMPqpvPN3rsfEJKV2pfp9mihe958G?cluster=devnet) |

---

## Defense-in-Depth Architecture

1. **Layer 1 — AI Guardian (`meta-llama/llama-prompt-guard-2-86m` on Groq):** inspects incoming prompts in real time. On injection detection (e.g., `score=0.9993`), the Guardian autonomously submits `trigger_circuit_breaker` on Solana Devnet, freezing the agent across all rails.
2. **Layer 2 — On-Chain Solana Policy PDA (`AgentPolicy`):** even if an attacker coerces the LLM (`openai/gpt-oss-20b`) or bypasses Layer 1, every tool call must be Ed25519-signed and verified against the Solana PDA (`max_per_tx`, `daily_limit`, `allowed_scopes` bitmask, monotonic `tx_count` nonce, slot freshness, `is_active`, `circuit_broken`) before execution.
3. **Layer 3 — Owner Kill-Switch:** the human owner can revoke the agent on-chain in <1 second (`kill_agent`), immediately blocking all x402 and Pollar MCP traffic.

---

## Repository Structure

- `programs/blockauth/` — Custom Anchor smart contract (`register_agent`, `update_policy`, `record_authorized_spend`, `trigger_circuit_breaker`, `kill_agent`) + 7 LiteSVM security unit tests.
- `packages/sdk/` — Shared TypeScript SDK (`@blockauth/sdk`) for PDA derivation, canonical Ed25519 request signing, on-chain policy verification, and instruction builders.
- `apps/merchant-api/` — Dual-Rail Express gateway (`x402` + live `Pollar MCP` + autonomous `Groq` agent + telemetry feed + 12-scenario live Devnet E2E suite).
- `apps/web/` — Next.js Control Plane & Red-Team Arena (Next.js 16 + Tailwind v4 — Control Plane, Groq Agent Arena, Attack Simulator (Next.js 16 + Tailwind v4 — Control Plane, Groq Agent Arena, Attack Simulator & Live Telemetry). Live Telemetry)..

---

## Verified Test Results

- **Anchor Program (LiteSVM):** `7/7` security tests passing.
- **SDK (`@blockauth/sdk`):** `3/3` unit tests passing.
- **Live Devnet + Pollar MCP + Groq E2E (`pnpm e2e`):** `12/12` passing (x402 discovery & spend, live Pollar pay & `whoami` MCP, unauthorized `delete_application` `403 SCOPE_DENIED`, 9 USDC drain `403 EXCEEDS_PER_TX_LIMIT`, replay nonce `403 REPLAY_DETECTED`, autonomous Groq agent benign + coerced drain blocked on-chain, Prompt Guard 2 `score=0.9993` auto circuit-breaker, Owner Kill-Switch `838ms` + clean reset).

---

## Quick Start

    pnpm install
    pnpm build:sdk
    pnpm test:program
    pnpm test:sdk
    pnpm dev:api
    pnpm e2e

## License

MIT — Open-source for the DEV3PACK Solana Hackathon.
