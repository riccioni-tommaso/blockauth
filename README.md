# BlockAuth

**Zero-Trust Agentic Security Control Plane on Solana**

BlockAuth enforces on-chain spend limits, scope bitmasks, replay protection, and automated AI circuit-breakers for autonomous agents operating across **x402** payments and **Pollar MCP** tool execution.

---

## Screenshots

### 1. Control Plane Overview
![BlockAuth Home](docs/home.jpg)

### 2. On-Chain Policy PDA, Spend Limits & Interactive Scope Bitmask
![BlockAuth Define Policy](docs/policy.jpg)

### 3. Defense-in-Depth Execution, Prompt Guard Circuit-Breaker & Audit Telemetry
![BlockAuth Operations & Defense](docs/operations.jpg)

---

## Architecture & Defense-in-Depth Flow

BlockAuth separates **Owner** authority (Phantom Wallet + on-chain **Policy PDA** on Solana Devnet) from **Agent** execution (`treasury-bot-01`), placing a Zero-Trust gateway and a two-stage AI defense pipeline in front of external rails.

```mermaid
flowchart TD
    Owner["Owner (Phantom Wallet)"] -->|"Auth / Policy Updates / Kill-Switch / Reset"| PDA[("Solana Devnet Policy PDA\n(Anchor Program)")]
    User["Operator / Prompt"] --> Arena["Agent Arena & Dual-Rail Simulator"]
    Arena --> Gateway["BlockAuth Zero-Trust Gateway"]

    Gateway --> Guard["Stage 1: Groq Meta Llama Prompt Guard 2"]
    Guard -->|"Prompt Injection Detected\n(Auto Circuit-Breaker)"| PDA
    Guard -->|"Safe Prompt"| LLM["Stage 2: Groq LLM (gpt-oss-20b)"]

    LLM -->|"Tool Call + Nonce + Scope"| Gateway
    Gateway -->|"Verify Signature, Nonce,\nSpend Caps & Scope Bitmask"| PDA
    PDA -->|"Allowed"| Rails["x402 Payments & Pollar MCP (Live)"]
    PDA -->|"Denied / Killed / Frozen"| Block["HTTP 403 Policy Rejection"]

    Gateway --> Telemetry["Live Audit Telemetry\n(Solana Explorer Links + JSON/CSV Export)"]
```

### Key Security Controls

* **On-Chain Policy PDA (Solana Devnet / Anchor):** Stores `maxPerTx`, `dailyLimit`, `spentToday`, `txCount` (nonce), `allowedScopes` bitmask (`X402_PAY = 1`, `POLLAR_PAY = 2`, `MCP_READ = 4`, `MCP_WRITE = 8`), `isActive`, and circuit-breaker state.
* **Two-Stage AI Defense:** Incoming prompts are screened first by **Meta Llama Prompt Guard 2** (`meta-llama/llama-prompt-guard-2-86m`) on Groq before reaching the autonomous **gpt-oss-20b** model. High-risk prompt injections trip the on-chain circuit-breaker automatically via `trigger_circuit_breaker` without exposing tools or funds.
* **Spend Caps & Scope Bitmasks:** Every x402 or Pollar MCP request is checked against per-transaction and 24-hour USDC caps as well as allowed bitmask scopes, returning `HTTP 403` on violations or replay attempts.
* **Kill-Switch, Reset & Audit Export:** Owners can halt or re-arm the agent (`spentToday` is preserved across resets to prevent daily cap bypass) and export live audit logs as **JSON** or **CSV**.

---

## Tech Stack

* **On-Chain:** Solana Devnet, Anchor, TypeScript SDK (`@blockauth/sdk`)
* **AI & Security:** Groq API (`meta-llama/llama-prompt-guard-2-86m` + `gpt-oss-20b`)
* **Agent & Payment Rails:** x402 protocol, Pollar MCP
* **Frontend & API:** Next.js (`apps/web`), Merchant & Gateway API (`apps/merchant-api`)

---

## Running Locally

### 1. Environment Variables
Copy `.env.example` to `.env` (if present) and configure your keys:

| Variable | Description |
| :--- | :--- |
| `GROQ_API_KEY` | Groq API key for Prompt Guard 2 and autonomous agent reasoning |
| `POLLAR_API_KEY` | Pollar MCP API key for live tool execution |
| `SOLANA_RPC_URL` | Solana Devnet RPC endpoint (defaults to `https://api.devnet.solana.com`) |
| `NEXT_PUBLIC_API_URL` | Gateway API URL for the web dashboard (defaults to `http://localhost:4000`) |

### 2. Start Services

```bash
pnpm install
pnpm dev:api            # Starts Merchant & Security Gateway on http://localhost:4000
pnpm --filter web dev   # Starts Next.js Control Plane UI on http://localhost:3000
```
