import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { recordAudit } from "../lib/audit.js";
import { PREPARERS, requireMember, requireUser } from "../lib/auth.js";
import { HttpError } from "../lib/errors.js";
import { amountString } from "../payments/money.js";
import { expireLapsed } from "../payments/store.js";
import { ownSupplier } from "./suppliers.js";

const { invoices, suppliers } = schema;

const companyParams = z.object({ companyId: z.string().uuid() });

const body = z.object({
  supplierId: z.string().uuid(),
  number: z.string().trim().min(1).max(60),
  currency: z.enum(["USDC", "DXA"]),
  amount: amountString,
  description: z.string().trim().max(1000).optional(),
  dueDate: z.string().date().optional(),
  document: z
    .object({ name: z.string().trim().min(1).max(200), base64: z.string().base64().min(4) })
    .optional(),
});

export async function invoiceRoutes(app: FastifyInstance) {
  app.get("/companies/:companyId/invoices", async (req) => {
    await requireUser(req);
    const { companyId } = companyParams.parse(req.params);
    await requireMember(req, companyId);
    await expireLapsed(companyId);
    const rows = await db
      .select({ invoice: invoices, supplierName: suppliers.name })
      .from(invoices)
      .innerJoin(suppliers, eq(invoices.supplierId, suppliers.id))
      .where(eq(invoices.businessId, companyId))
      .orderBy(desc(invoices.createdAt));
    return rows.map((r) => ({ ...r.invoice, supplierName: r.supplierName }));
  });

  app.post("/companies/:companyId/invoices", async (req) => {
    await requireUser(req);
    const { companyId } = companyParams.parse(req.params);
    const { session } = await requireMember(req, companyId, PREPARERS);
    const { document, ...input } = body.parse(req.body);
    await ownSupplier(db, companyId, input.supplierId);

    // Only the fingerprint is kept: enough to prove which file was invoiced.
    const documentHash = document
      ? createHash("sha256").update(Buffer.from(document.base64, "base64")).digest("hex")
      : null;
    const [invoice] = await db
      .insert(invoices)
      .values({
        ...input,
        businessId: companyId,
        documentHash,
        documentName: document?.name,
        createdBy: session.user.id,
      })
      .onConflictDoNothing()
      .returning();
    if (!invoice) throw new HttpError(409, "That supplier already has an invoice with this number.");
    await recordAudit({
      businessId: companyId,
      actorType: "user",
      actorId: session.user.id,
      action: "invoice.created",
      subjectType: "invoice",
      subjectId: invoice.id,
      data: { number: invoice.number, amount: invoice.amount, currency: invoice.currency, documentHash },
    });
    return invoice;
  });

  app.post("/companies/:companyId/invoices/:invoiceId/cancel", async (req) => {
    await requireUser(req);
    const { companyId, invoiceId } = companyParams.extend({ invoiceId: z.string().uuid() }).parse(req.params);
    const { session } = await requireMember(req, companyId, PREPARERS);
    const [canceled] = await db
      .update(invoices)
      .set({ status: "canceled" })
      .where(and(eq(invoices.id, invoiceId), eq(invoices.businessId, companyId), eq(invoices.status, "open")))
      .returning({ id: invoices.id });
    if (!canceled) throw new HttpError(409, "Only an open invoice of this company can be canceled.");
    await recordAudit({
      businessId: companyId,
      actorType: "user",
      actorId: session.user.id,
      action: "invoice.canceled",
      subjectType: "invoice",
      subjectId: invoiceId,
    });
    return { status: "canceled" };
  });
}
