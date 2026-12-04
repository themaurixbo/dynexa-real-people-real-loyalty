import { fromMicro, toMicro } from "./money.js";

/**
 * The deterministic rules a supplier payment must satisfy. Pure: same facts,
 * same verdict. Nothing that proposes a payment can change what this returns.
 */

export interface PaymentFacts {
  amount: string;
  currency: string;
  chainId: number;
  allowedChainId: number;
  supplierVerified: boolean;
  /** the wallet the intent was frozen to, as it stands now */
  walletApproved: boolean;
  walletMatches: boolean;
  policy: { maxPerPayment: string; dailyLimit: string; autoApproveUpTo: string } | null;
  /** other payments of this currency that passed submission in the last 24 hours */
  committedToday: string;
}

export interface Check {
  code: string;
  ok: boolean;
  detail: string;
}

export type Verdict =
  | { outcome: "rejected"; checks: Check[]; reason: string }
  | { outcome: "approval_required" | "approved"; checks: Check[] };

export function evaluatePayment(f: PaymentFacts): Verdict {
  const checks: Check[] = [];
  const check = (code: string, ok: boolean, detail: string) => checks.push({ code, ok, detail });

  check("CHAIN_ALLOWED", f.chainId === f.allowedChainId, `Payments settle on chain ${f.allowedChainId}.`);
  check("SUPPLIER_VERIFIED", f.supplierVerified, "The supplier must pass the company's review.");
  check("WALLET_APPROVED", f.walletApproved, "The destination wallet must be approved.");
  check("WALLET_UNCHANGED", f.walletMatches, "The destination must match the approved wallet.");
  check("CURRENCY_ALLOWED", f.policy !== null, `A spending policy for ${f.currency} is required.`);

  if (f.policy) {
    const amount = toMicro(f.amount);
    const total = toMicro(f.committedToday) + amount;
    check(
      "WITHIN_PAYMENT_LIMIT",
      amount <= toMicro(f.policy.maxPerPayment),
      `Limit per payment: ${fromMicro(toMicro(f.policy.maxPerPayment))} ${f.currency}.`,
    );
    check(
      "WITHIN_DAILY_LIMIT",
      total <= toMicro(f.policy.dailyLimit),
      `This would make ${fromMicro(total)} of ${fromMicro(toMicro(f.policy.dailyLimit))} ${f.currency} in 24 hours.`,
    );
  }

  const failed = checks.find((c) => !c.ok);
  if (failed) return { outcome: "rejected", checks, reason: failed.detail };
  const auto = toMicro(f.amount) <= toMicro(f.policy!.autoApproveUpTo);
  return { outcome: auto ? "approved" : "approval_required", checks };
}
