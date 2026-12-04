import { and, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { db, schema } from "../db/client.js";
import { recordAudit } from "../lib/audit.js";
import { env } from "../lib/env.js";
import { fromMicro, toMicro } from "./money.js";
import { evaluatePayment } from "./policy.js";

const { paymentIntents, invoices, suppliers, supplierWallets, treasuryPolicies } = schema;

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Intent = typeof paymentIntents.$inferSelect;

export const INTENT_TTL_MS = 24 * 60 * 60 * 1000;
/** States in which nothing has left the treasury yet, so the intent can still lapse or be called off. */
export const CANCELLABLE = ["draft", "submitted", "approval_required", "approved"] as const;
const COMMITTED = ["approval_required", "approved", "executing", "confirmed", "reconciled"] as const;

/**
 * Every change to a company's payments runs here, one at a time, so limits and
 * one-live-payment rules cannot be raced. Lapsed intents are cleared first.
 */
export async function withPayments<T>(businessId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`payments:${businessId}`}))`);
    return work(tx);
  });
}

export async function expireLapsed(businessId: string) {
  await withPayments(businessId, async (tx) => {
    const lapsed = await tx
      .select()
      .from(paymentIntents)
      .where(
        and(
          eq(paymentIntents.businessId, businessId),
          inArray(paymentIntents.status, [...CANCELLABLE]),
          lt(paymentIntents.expiresAt, new Date()),
        ),
      );
    for (const intent of lapsed) {
      await close(tx, intent, "expired", "Not completed in time.", { actorType: "system" });
    }
  });
}

/** Ends a payment that never moved money and frees its invoice. */
export async function close(
  tx: Tx,
  intent: Intent,
  status: "rejected" | "expired",
  reason: string,
  actor: { actorType: string; actorId?: string },
) {
  await tx
    .update(paymentIntents)
    .set({ status, statusReason: reason })
    .where(eq(paymentIntents.id, intent.id));
  await tx
    .update(invoices)
    .set({ status: "open" })
    .where(and(eq(invoices.id, intent.invoiceId), eq(invoices.status, "payment_pending")));
  await auditIntent(tx, intent, `payment.${status}`, actor, { reason });
}

export async function auditIntent(
  tx: Tx,
  intent: Intent,
  action: string,
  actor: { actorType: string; actorId?: string },
  data: Record<string, unknown> = {},
) {
  await recordAudit(
    {
      ...actor,
      businessId: intent.businessId,
      action,
      subjectType: "payment_intent",
      subjectId: intent.id,
      data: { amount: intent.amount, currency: intent.currency, to: intent.toAddress, ...data },
    },
    tx,
  );
}

/** Reads today's facts for an intent and applies the policy to them. */
export async function judge(tx: Tx, intent: Intent) {
  const [supplier] = await tx.select().from(suppliers).where(eq(suppliers.id, intent.supplierId));
  const [wallet] = await tx
    .select()
    .from(supplierWallets)
    .where(eq(supplierWallets.id, intent.supplierWalletId));
  const [policy] = await tx
    .select()
    .from(treasuryPolicies)
    .where(
      and(
        eq(treasuryPolicies.businessId, intent.businessId),
        eq(treasuryPolicies.currency, intent.currency),
      ),
    );
  const committed = await tx
    .select({ amount: paymentIntents.amount })
    .from(paymentIntents)
    .where(
      and(
        eq(paymentIntents.businessId, intent.businessId),
        eq(paymentIntents.currency, intent.currency),
        ne(paymentIntents.id, intent.id),
        inArray(paymentIntents.status, [...COMMITTED]),
        gt(paymentIntents.submittedAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
      ),
    );

  return evaluatePayment({
    amount: intent.amount,
    currency: intent.currency,
    chainId: intent.chainId,
    allowedChainId: env.paymentChainId,
    supplierVerified: supplier.kyb === "verified",
    walletApproved: wallet.status === "approved",
    walletMatches: wallet.address === intent.toAddress && wallet.chainId === intent.chainId,
    policy: policy ?? null,
    committedToday: fromMicro(committed.reduce((sum, p) => sum + toMicro(p.amount), 0n)),
  });
}
