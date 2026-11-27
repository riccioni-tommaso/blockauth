import type { NextFunction, Request, Response } from "express";
import { Keypair, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  type VerificationAllowed,
  buildRecordAuthorizedSpendIx,
  verifyAgentRequestOnChain,
} from "@blockauth/sdk";
import { CONFIG, connection } from "../config.js";
import { type EventRail, explorerTxUrl, recordEvent } from "../events.js";

export interface BlockAuthRequestContext {
  verification: VerificationAllowed;
  amount: bigint;
  scope: number;
  rail: EventRail;
  action: string;
}

declare global {
  namespace Express {
    interface Request {
      blockauth?: BlockAuthRequestContext;
    }
  }
}

export interface GuardOptions {
  rail: EventRail;
  resolveIntent: (req: Request) => {
    amount: bigint;
    scope: number;
    action: string;
  };
}

export function blockauthGuard(options: GuardOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { amount, scope, action } = options.resolveIntent(req);
      const canonicalPath = req.originalUrl.split("?")[0];

      const result = await verifyAgentRequestOnChain({
        connection,
        headers: req.headers,
        method: req.method,
        path: canonicalPath,
        amount,
        scope,
        body: req.body,
        programId: CONFIG.programId,
      });

      if (!result.allowed) {
        recordEvent({
          rail: options.rail,
          action,
          status: "DENY",
          reasonCode: result.code,
          reason: result.reason,
          amount: amount.toString(),
          scope,
          slot: result.currentSlot?.toString(),
          latencyMs: result.latencyMs,
        });

        res.status(403).json({
          ok: false,
          code: result.code,
          reason: result.reason,
          slot: result.currentSlot?.toString() ?? null,
          pda: result.policy?.pda.toBase58() ?? null,
          latencyMs: result.latencyMs,
        });
        return;
      }

      req.blockauth = {
        verification: result,
        amount,
        scope,
        rail: options.rail,
        action,
      };
      next();
    } catch (err) {
      console.error("[blockauthGuard] error:", err);
      res.status(500).json({
        ok: false,
        code: "GUARD_INTERNAL_ERROR",
        reason: err instanceof Error ? err.message : "Unknown verification error",
      });
    }
  };
}

export async function commitOnChainAuditSpend(
  ctx: BlockAuthRequestContext,
  guardian: Keypair
): Promise<{ txSignature: string; explorerUrl: string }> {
  const { verification, amount, scope } = ctx;
  const ix = buildRecordAuthorizedSpendIx({
    authority: guardian.publicKey,
    owner: verification.policy.owner,
    agent: verification.policy.agent,
    amount,
    requiredScope: scope,
    submittedSlot: verification.submittedSlot,
    expectedNonce: verification.nonce,
    actionHash: verification.actionHash,
    programId: CONFIG.programId,
  });

  const txSignature = await sendAndConfirmTransaction(
    connection,
    new Transaction().add(ix),
    [guardian],
    { commitment: "confirmed" }
  );

  return {
    txSignature,
    explorerUrl: explorerTxUrl(txSignature),
  };
}
