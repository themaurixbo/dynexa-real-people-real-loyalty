import { and, desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { recordAudit } from "../lib/audit.js";
import { APPROVERS, PREPARERS, requireMember, requireUser } from "../lib/auth.js";
import { env } from "../lib/env.js";
import { HttpError } from "../lib/errors.js";
import { atMost, limitString } from "../payments/money.js";
import {
  auditIntent,
  CANCELLABLE,
  close,
  expireLapsed,
  INTENT_TTL_MS,
  judge,
  type Tx,
  withPayments,
} from "../payments/store.js";

/**
 * Supplier payment intents: draft -> submitted -> approval_required | approved.
 * Nothing here moves money. Execution belongs to the on-chain payment contract,
 * and until it exists an intent stops at "approved".
 */

const { paymentIntents, paymentApprovals, invoices, suppliers, supplierWallets, treasuryPolicies } = schema;

const companyParams = z.object({ companyId: z.string().uuid() });
const paymentParams = companyParams.extend({ paymentId: z.string().uuid() });
const currency = z.enum(["USDC", "DXA"]);
const idempotencyKey = z
  .string({ required_error: "Send an Idempotency-Key header" })
  .regex(/^[A-Za-z0-9._:-]{8,100}$/, "Idempotency-Key must be 8-100 letters, digits or . _ : -");

async function ownIntent(tx: Tx, businessId: string, paymentId: string) {
  const [intent] = await tx
    .select()
    .from(paymentIntents)
    .where(and(eq(paymentIntents.id, paymentId), eq(paymentIntents.businessId, businessId)));
  if (!intent) throw new HttpError(404, "Payment not found.");
  return intent;
}

export async function paymentRoutes(app: FastifyInstance) {
  app.get("/companies/:companyId/policies", async (req) => {
    await requireUser(req);
    const { companyId } = companyParams.parse(req.params);
    await requireMember(req, companyId);
    return db.select().from(treasuryPolicies).where(eq(treasuryPolicies.businessId, companyId));
  });

  app.put("/companies/:companyId/policies/:currency", async (req) => {
    await requireUser(req);
    const params = companyParams.extend({ currency }).parse(req.params);
    const { session } = await requireMember(req, params.companyId, ["owner"]);
    const limits = z
      .object({ maxPerPayment: limitString, dailyLimit: limitString, autoApproveUpTo: limitString.default("0") })
      .refine((l) => atMost(l.autoApproveUpTo, l.maxPerPayment), {
        message: "Automatic approval cannot exceed the limit per payment",
        path: ["autoApproveUpTo"],
      })
      .refine((l) => atMost(l.maxPerPayment, l.dailyLimit), {
        message: "The limit per payment cannot exceed the daily limit",
        path: ["maxPerPayment"],
      })
      .parse(req.body);
    return withPayments(params.companyId, async (tx) => {
      const set = { ...limits, updatedBy: session.user.id, updatedAt: new Date() };
      const [row] = await tx
        .insert(treasuryPolicies)
        .values({ businessId: params.companyId, currency: params.currency, ...set })
        .onConflictDoUpdate({ target: [treasuryPolicies.businessId, treasuryPolicies.currency], set })
        .returning();
      await recordAudit(
        {
          businessId: params.companyId,
          actorType: "user",
          actorId: session.user.id,
          action: "policy.updated",
          data: { currency: params.currency, ...limits },
        },
        tx,
      );
      return row;
    });
  });

  app.get("/companies/:companyId/payments", async (req) => {
    await requireUser(req);
    const { companyId } = companyParams.parse(req.params);
    await requireMember(req, companyId);
    await expireLapsed(companyId);
    const rows = await db
      .select({ payment: paymentIntents, invoiceNumber: invoices.number, supplierName: suppliers.name })
      .from(paymentIntents)
      .innerJoin(invoices, eq(paymentIntents.invoiceId, invoices.id))
      .innerJoin(suppliers, eq(paymentIntents.supplierId, suppliers.id))
      .where(eq(paymentIntents.businessId, companyId))
      .orderBy(desc(paymentIntents.createdAt));
    const approvals = rows.length
      ? await db
          .select()
          .from(paymentApprovals)
          .where(inArray(paymentApprovals.intentId, rows.map((r) => r.payment.id)))
      : [];
    return rows.map((r) => ({
      ...r.payment,
      invoiceNumber: r.invoiceNumber,
      supplierName: r.supplierName,
      approvals: approvals.filter((a) => a.intentId === r.payment.id),
    }));
  });

  // Drafts a payment for an invoice. Amount, currency and destination come from
  // the records, never from this request. Retrying with the same key is safe.
  app.post("/companies/:companyId/payments", async (req) => {
    await requireUser(req);
    const { companyId } = companyParams.parse(req.params);
    const { session } = await requireMember(req, companyId, PREPARERS);
    const key = idempotencyKey.parse(req.headers["idempotency-key"]);
    const { invoiceId } = z.object({ invoiceId: z.string().uuid() }).strict().parse(req.body);
    await expireLapsed(companyId);

    return withPayments(companyId, async (tx) => {
      const [repeat] = await tx
        .select()
        .from(paymentIntents)
        .where(and(eq(paymentIntents.businessId, companyId), eq(paymentIntents.idempotencyKey, key)));
      if (repeat) {
        if (repeat.invoiceId !== invoiceId) {
          throw new HttpError(409, "This Idempotency-Key was used for another invoice.");
        }
        return repeat;
      }

      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), eq(invoices.businessId, companyId)));
      if (!invoice) throw new HttpError(404, "Invoice not found.");
      if (invoice.status !== "open") {
        throw new HttpError(409, `This invoice is ${invoice.status.replace("_", " ")}.`);
      }
      const [wallet] = await tx
        .select()
        .from(supplierWallets)
        .where(
          and(
            eq(supplierWallets.supplierId, invoice.supplierId),
            eq(supplierWallets.chainId, env.paymentChainId),
            eq(supplierWallets.status, "approved"),
          ),
        );
      if (!wallet) throw new HttpError(409, "This supplier has no approved wallet yet.");

      const [intent] = await tx
        .insert(paymentIntents)
        .values({
          businessId: companyId,
          invoiceId,
          supplierId: invoice.supplierId,
          supplierWalletId: wallet.id,
          toAddress: wallet.address,
          chainId: wallet.chainId,
          currency: invoice.currency,
          amount: invoice.amount,
          idempotencyKey: key,
          expiresAt: new Date(Date.now() + INTENT_TTL_MS),
          createdBy: session.user.id,
        })
        .returning();
      // conditional: the invoice may have been canceled since it was read
      const taken = await tx
        .update(invoices)
        .set({ status: "payment_pending" })
        .where(and(eq(invoices.id, invoiceId), eq(invoices.status, "open")))
        .returning({ id: invoices.id });
      if (!taken.length) throw new HttpError(409, "This invoice is no longer open.");
      await auditIntent(tx, intent, "payment.drafted", { actorType: "user", actorId: session.user.id });
      return intent;
    });
  });

  app.post("/companies/:companyId/payments/:paymentId/submit", async (req) => {
    await requireUser(req);
    const { companyId, paymentId } = paymentParams.parse(req.params);
    const { session } = await requireMember(req, companyId, PREPARERS);
    const actor = { actorType: "user", actorId: session.user.id };
    await expireLapsed(companyId);

    return withPayments(companyId, async (tx) => {
      const intent = await ownIntent(tx, companyId, paymentId);
      if (intent.status !== "draft") throw new HttpError(409, `This payment is ${intent.status}.`);
      await auditIntent(tx, intent, "payment.submitted", actor);
      const verdict = await judge(tx, intent);
      await tx
        .update(paymentIntents)
        .set({ checks: verdict.checks, submittedAt: new Date() })
        .where(eq(paymentIntents.id, intent.id));
      if (verdict.outcome === "rejected") {
        await close(tx, intent, "rejected", verdict.reason, { actorType: "policy" });
        return { status: "rejected", reason: verdict.reason, checks: verdict.checks };
      }
      await tx
        .update(paymentIntents)
        .set({ status: verdict.outcome })
        .where(eq(paymentIntents.id, intent.id));
      await auditIntent(tx, intent, `payment.${verdict.outcome}`, { actorType: "policy" });
      return { status: verdict.outcome, checks: verdict.checks };
    });
  });

  app.post("/companies/:companyId/payments/:paymentId/approve", async (req) => {
    await requireUser(req);
    const { companyId, paymentId } = paymentParams.parse(req.params);
    const { session, business } = await requireMember(req, companyId, APPROVERS);
    const { note } = z.object({ note: z.string().trim().max(500).optional() }).parse(req.body ?? {});
    await expireLapsed(companyId);

    return withPayments(companyId, async (tx) => {
      const intent = await ownIntent(tx, companyId, paymentId);
      if (intent.status !== "approval_required") {
        throw new HttpError(409, `This payment is ${intent.status.replace("_", " ")}.`);
      }
      if (business.requireSecondPerson && intent.createdBy === session.user.id) {
        throw new HttpError(403, "Someone else has to approve a payment you prepared.");
      }
      // Limits and wallets may have changed since submission: judge again.
      const verdict = await judge(tx, intent);
      if (verdict.outcome === "rejected") throw new HttpError(409, verdict.reason);
      await tx
        .insert(paymentApprovals)
        .values({ intentId: intent.id, userId: session.user.id, decision: "approve", note });
      await tx
        .update(paymentIntents)
        .set({ status: "approved", checks: verdict.checks, expiresAt: new Date(Date.now() + INTENT_TTL_MS) })
        .where(eq(paymentIntents.id, intent.id));
      await auditIntent(tx, intent, "payment.approved", { actorType: "user", actorId: session.user.id }, { note });
      return { status: "approved", checks: verdict.checks };
    });
  });

  app.post("/companies/:companyId/payments/:paymentId/reject", async (req) => {
    await requireUser(req);
    const { companyId, paymentId } = paymentParams.parse(req.params);
    const { session, role } = await requireMember(req, companyId);
    const { reason } = z
      .object({ reason: z.string().trim().min(3).max(500).default("Called off.") })
      .parse(req.body ?? {});
    await expireLapsed(companyId);

    return withPayments(companyId, async (tx) => {
      const intent = await ownIntent(tx, companyId, paymentId);
      if (!APPROVERS.includes(role) && intent.createdBy !== session.user.id) {
        throw new HttpError(403, "Only an approver or the person who prepared it can call this off.");
      }
      if (!(CANCELLABLE as readonly string[]).includes(intent.status)) {
        throw new HttpError(409, `This payment is ${intent.status}.`);
      }
      await tx
        .insert(paymentApprovals)
        .values({ intentId: intent.id, userId: session.user.id, decision: "reject", note: reason })
        .onConflictDoUpdate({
          target: [paymentApprovals.intentId, paymentApprovals.userId],
          set: { decision: "reject", note: reason },
        });
      await close(tx, intent, "rejected", reason, { actorType: "user", actorId: session.user.id });
      return { status: "rejected", reason };
    });
  });
}
