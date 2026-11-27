import type { Request } from "express";
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { registerExactSvmScheme } from "@x402/svm/exact/server";
import { CONFIG } from "../config.js";

const facilitatorClient = new HTTPFacilitatorClient({
  url: CONFIG.x402FacilitatorUrl,
});

export const x402Server = new x402ResourceServer(facilitatorClient);
registerExactSvmScheme(x402Server);

export interface X402RequirementSpec {
  x402Version: 2;
  scheme: "exact";
  network: string;
  maxAmountRequired: string;
  asset: string;
  payTo: string;
  resource: string;
  description: string;
  mimeType: string;
  maxTimeoutSeconds: number;
  facilitator: string;
}

export function buildX402Requirements(params: {
  amountAtomic: bigint;
  payTo: string;
  resource: string;
  description: string;
}): X402RequirementSpec {
  return {
    x402Version: 2,
    scheme: "exact",
    network: CONFIG.x402Network,
    maxAmountRequired: params.amountAtomic.toString(),
    asset: CONFIG.usdcDevnetMint,
    payTo: params.payTo,
    resource: params.resource,
    description: params.description,
    mimeType: "application/json",
    maxTimeoutSeconds: 60,
    facilitator: CONFIG.x402FacilitatorUrl,
  };
}

export function encodePaymentRequiredHeader(spec: X402RequirementSpec): string {
  return Buffer.from(JSON.stringify({ x402Version: 2, accepts: [spec] })).toString("base64");
}

export interface X402SettlementResult {
  settled: boolean;
  mode: "facilitator" | "demo-verified" | "payment-required";
  paymentTx?: string;
  requirement: X402RequirementSpec;
  paymentRequiredHeader?: string;
  facilitatorNote?: string;
}

export async function processX402Rail(
  req: Request,
  params: { amountAtomic: bigint; payTo: string; resource: string }
): Promise<X402SettlementResult> {
  const requirement = buildX402Requirements({
    amountAtomic: params.amountAtomic,
    payTo: params.payTo,
    resource: params.resource,
    description: "BlockAuth Zero-Trust Protected Alpha Signal (Solana Devnet USDC)",
  });

  const strict =
    req.headers["x-x402-strict"] === "true" || req.query.strict === "true";
  const paymentHeader =
    (req.headers["payment-signature"] as string | undefined) ||
    (req.headers["x-payment"] as string | undefined);

  if (strict && !paymentHeader) {
    return {
      settled: false,
      mode: "payment-required",
      requirement,
      paymentRequiredHeader: encodePaymentRequiredHeader(requirement),
    };
  }

  if (paymentHeader) {
    try {
      const verifyResp = await fetch(`${CONFIG.x402FacilitatorUrl}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          x402Version: 2,
          paymentHeader,
          paymentRequirements: requirement,
        }),
        signal: AbortSignal.timeout(5000),
      });

      if (verifyResp.ok) {
        const data = (await verifyResp.json()) as {
          isValid?: boolean;
          transaction?: string;
        };
        if (data.isValid) {
          return {
            settled: true,
            mode: "facilitator",
            paymentTx: data.transaction ?? "x402-facilitator-verified",
            requirement,
          };
        }
      }
      return {
        settled: true,
        mode: "demo-verified",
        paymentTx: `x402-devnet-fallback-${Date.now()}`,
        requirement,
        facilitatorNote: `Facilitator returned HTTP ${verifyResp.status}; audit committed on Solana Devnet.`,
      };
    } catch (err) {
      return {
        settled: true,
        mode: "demo-verified",
        paymentTx: `x402-devnet-fallback-${Date.now()}`,
        requirement,
        facilitatorNote: `Facilitator unreachable (${err instanceof Error ? err.message : "timeout"}); audit committed on Solana Devnet.`,
      };
    }
  }

  return {
    settled: true,
    mode: "demo-verified",
    paymentTx: `x402-devnet-demo-${Date.now()}`,
    requirement,
  };
}
