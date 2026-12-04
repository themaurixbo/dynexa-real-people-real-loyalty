import { and, desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { getAddress, isAddress, zeroAddress } from "viem";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { recordAudit } from "../lib/audit.js";
import { APPROVERS, PREPARERS, requireMember, requireUser } from "../lib/auth.js";
import { env } from "../lib/env.js";
import { HttpError } from "../lib/errors.js";
import { CANCELLABLE, close, type Tx, withPayments } from "../payments/store.js";

const { suppliers, supplierWallets, paymentIntents } = schema;

const companyParams = z.object({ companyId: z.string().uuid() });
const supplierParams = companyParams.extend({ supplierId: z.string().uuid() });
const walletParams = supplierParams.extend({ walletId: z.string().uuid() });

const walletAddress = z
  .string()
  .refine((v) => isAddress(v), "Not a valid address (check the capital letters)")
  .refine((v) => v !== zeroAddress, "The zero address cannot receive payments")
  .transform((v) => getAddress(v));

/** A supplier of this company; anyone else's looks like it does not exist. */
export async function ownSupplier(tx: Tx | typeof db, businessId: string, supplierId: string) {
  const [supplier] = await tx
    .select()
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.businessId, businessId)));
  if (!supplier) throw new HttpError(404, "Supplier not found.");
  return supplier;
}

function assertSecondPerson(required: boolean, author: string | null, me: string) {
  if (required && author === me) throw new HttpError(403, "Someone else has to approve what you entered.");
}

/** Calls off unpaid intents that point at a wallet which is no longer approved. */
async function cancelPaymentsTo(tx: Tx, walletId: string, actorId: string) {
  const open = await tx
    .select()
    .from(paymentIntents)
    .where(
      and(eq(paymentIntents.supplierWalletId, walletId), inArray(paymentIntents.status, [...CANCELLABLE])),
    );
  for (const intent of open) {
    await close(tx, intent, "rejected", "The supplier's wallet changed.", { actorType: "user", actorId });
  }
}

export async function supplierRoutes(app: FastifyInstance) {
  app.get("/companies/:companyId/suppliers", async (req) => {
    await requireUser(req);
    const { companyId } = companyParams.parse(req.params);
    await requireMember(req, companyId);
    const rows = await db
      .select()
      .from(suppliers)
      .where(eq(suppliers.businessId, companyId))
      .orderBy(desc(suppliers.createdAt));
    const wallets = await db
      .select()
      .from(supplierWallets)
      .where(eq(supplierWallets.businessId, companyId))
      .orderBy(desc(supplierWallets.createdAt));
    return rows.map((s) => ({ ...s, wallets: wallets.filter((w) => w.supplierId === s.id) }));
  });

  app.post("/companies/:companyId/suppliers", async (req) => {
    await requireUser(req);
    const { companyId } = companyParams.parse(req.params);
    const { session } = await requireMember(req, companyId, PREPARERS);
    const body = z
      .object({
        name: z.string().trim().min(2).max(120),
        country: z.string().trim().min(2).max(60),
        taxId: z.string().trim().max(40).optional(),
      })
      .parse(req.body);
    const [supplier] = await db
      .insert(suppliers)
      .values({ ...body, businessId: companyId, createdBy: session.user.id })
      .onConflictDoNothing()
      .returning();
    if (!supplier) throw new HttpError(409, "That supplier is already registered.");
    await recordAudit({
      businessId: companyId,
      actorType: "user",
      actorId: session.user.id,
      action: "supplier.created",
      subjectType: "supplier",
      subjectId: supplier.id,
      data: body,
    });
    return { ...supplier, wallets: [] };
  });

  app.post("/companies/:companyId/suppliers/:supplierId/review", async (req) => {
    await requireUser(req);
    const { companyId, supplierId } = supplierParams.parse(req.params);
    const { session, business } = await requireMember(req, companyId, APPROVERS);
    const body = z
      .object({ status: z.enum(["verified", "rejected"]), note: z.string().trim().min(3).max(500) })
      .parse(req.body);
    return withPayments(companyId, async (tx) => {
      const supplier = await ownSupplier(tx, companyId, supplierId);
      if (body.status === "verified") {
        assertSecondPerson(business.requireSecondPerson, supplier.createdBy, session.user.id);
      }
      await tx
        .update(suppliers)
        .set({ kyb: body.status, kybNote: body.note, kybBy: session.user.id })
        .where(eq(suppliers.id, supplier.id));
      if (body.status === "rejected") {
        const wallets = await tx.select().from(supplierWallets).where(eq(supplierWallets.supplierId, supplierId));
        for (const w of wallets) await cancelPaymentsTo(tx, w.id, session.user.id);
      }
      await recordAudit(
        {
          businessId: companyId,
          actorType: "user",
          actorId: session.user.id,
          action: `supplier.${body.status}`,
          subjectType: "supplier",
          subjectId: supplier.id,
          data: { note: body.note },
        },
        tx,
      );
      return { status: body.status };
    });
  });

  app.post("/companies/:companyId/suppliers/:supplierId/wallets", async (req) => {
    await requireUser(req);
    const { companyId, supplierId } = supplierParams.parse(req.params);
    const { session } = await requireMember(req, companyId, PREPARERS);
    const body = z
      .object({ address: walletAddress, chainId: z.number().int().default(env.paymentChainId) })
      .parse(req.body);
    if (body.chainId !== env.paymentChainId) {
      throw new HttpError(400, `Supplier payments settle on chain ${env.paymentChainId}.`);
    }
    await ownSupplier(db, companyId, supplierId);
    const [wallet] = await db
      .insert(supplierWallets)
      .values({ ...body, businessId: companyId, supplierId, addedBy: session.user.id })
      .returning();
    await recordAudit({
      businessId: companyId,
      actorType: "user",
      actorId: session.user.id,
      action: "supplier_wallet.proposed",
      subjectType: "supplier_wallet",
      subjectId: wallet.id,
      data: body,
    });
    return wallet;
  });

  // Approving a destination is the step that stops a swapped-wallet fraud: it takes
  // a second person and a note of how the address was confirmed.
  app.post("/companies/:companyId/suppliers/:supplierId/wallets/:walletId/:decision", async (req) => {
    await requireUser(req);
    const { companyId, supplierId, walletId, decision } = walletParams
      .extend({ decision: z.enum(["approve", "revoke"]) })
      .parse(req.params);
    const { session, business } = await requireMember(req, companyId, APPROVERS);
    const { note } = z
      .object({
        note:
          decision === "approve"
            ? z.string().trim().min(10, "Say how you confirmed this address").max(500)
            : z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    return withPayments(companyId, async (tx) => {
      await ownSupplier(tx, companyId, supplierId);
      const [wallet] = await tx
        .select()
        .from(supplierWallets)
        .where(and(eq(supplierWallets.id, walletId), eq(supplierWallets.supplierId, supplierId)));
      if (!wallet) throw new HttpError(404, "Wallet not found.");

      const settle = async (id: string, status: "approved" | "revoked") => {
        await tx
          .update(supplierWallets)
          .set({ status, decidedBy: session.user.id, decidedAt: new Date(), ...(note && { verificationNote: note }) })
          .where(eq(supplierWallets.id, id));
        if (status === "revoked") await cancelPaymentsTo(tx, id, session.user.id);
      };

      if (decision === "approve") {
        if (wallet.status !== "proposed") throw new HttpError(409, `This wallet is already ${wallet.status}.`);
        assertSecondPerson(business.requireSecondPerson, wallet.addedBy, session.user.id);
        const previous = await tx
          .select()
          .from(supplierWallets)
          .where(
            and(
              eq(supplierWallets.supplierId, supplierId),
              eq(supplierWallets.chainId, wallet.chainId),
              eq(supplierWallets.status, "approved"),
            ),
          );
        for (const old of previous) await settle(old.id, "revoked");
      }
      const status = decision === "approve" ? "approved" : "revoked";
      await settle(wallet.id, status);
      await recordAudit(
        {
          businessId: companyId,
          actorType: "user",
          actorId: session.user.id,
          action: `supplier_wallet.${status}`,
          subjectType: "supplier_wallet",
          subjectId: wallet.id,
          data: { address: wallet.address, note },
        },
        tx,
      );
      return { status };
    });
  });
}
