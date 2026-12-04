import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { payMessage, signedBy } from "../lib/signatures.js";

const { posCharges, businesses, users, wallets, dynexaLedger } = schema;

/**
 * DYNEXA points: an off-chain loyalty balance (not USDC, no blockchain calls).
 * Earned from percentage-reward campaigns (see reward-agent.ts), spent at a
 * business's POS through a one-time "Cobrar" QR charge.
 */
export async function dynexaRoutes(app: FastifyInstance) {
  app.get("/dynexa/balance", async (req, reply) => {
    const { address } = z.object({ address: z.string() }).parse(req.query);
    const [wallet] = await db.select().from(wallets).where(eq(wallets.address, address));
    if (!wallet) return { balance: "0" };
    const [user] = await db.select().from(users).where(eq(users.id, wallet.ownerId));
    return { balance: user?.dynexaBalance ?? "0" };
  });

  // POS: "Cobrar" — pick an amount, get a one-time QR the customer scans.
  app.post("/dynexa/charges", async (req, reply) => {
    const { businessId, amountDynexa } = z
      .object({
        businessId: z.string().uuid(),
        amountDynexa: z
          .string()
          .regex(/^\d{1,7}(\.\d{1,2})?$/, "Amount must be a number like 10 or 10.50")
          .refine((v) => Number(v) > 0, "Amount must be above 0"),
      })
      .parse(req.body);
    const business = await db.query.businesses.findFirst({ where: eq(businesses.id, businessId) });
    if (!business) return reply.code(404).send({ error: "business not found" });

    const code = `POS-${randomBytes(4).toString("hex").toUpperCase()}`;
    const [charge] = await db
      .insert(posCharges)
      .values({ businessId, code, amountDynexa })
      .returning();
    return { code: charge.code, amountDynexa: charge.amountDynexa, businessName: business.name };
  });

  // Customer app: look up a scanned charge before showing the confirm dialog.
  app.get("/dynexa/charges/:code", async (req, reply) => {
    const { code } = req.params as { code: string };
    const charge = await db.query.posCharges.findFirst({ where: eq(posCharges.code, code) });
    if (!charge) return reply.code(404).send({ error: "not found" });
    const business = await db.query.businesses.findFirst({ where: eq(businesses.id, charge.businessId) });
    return {
      code: charge.code,
      amountDynexa: charge.amountDynexa,
      status: charge.status,
      businessName: business?.name ?? "Business",
    };
  });

  // Customer confirms "Sí" — moves the amount off their balance, no chain call.
  app.post("/dynexa/charges/:code/pay", async (req, reply) => {
    const { code } = req.params as { code: string };
    const { address, signature } = z
      .object({
        address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
        signature: z.string().regex(/^0x[a-fA-F0-9]+$/),
      })
      .parse(req.body);
    const charge = await db.query.posCharges.findFirst({ where: eq(posCharges.code, code) });
    if (!charge) return reply.code(404).send({ error: "not found" });
    if (charge.status !== "pending") {
      return reply.code(409).send({ error: `This charge was already ${charge.status}.` });
    }
    if (!(await signedBy(address, payMessage(charge.code, charge.amountDynexa), signature))) {
      return reply.code(401).send({ error: "Sign the payment with your own wallet." });
    }

    // The payer is whoever owns the signing wallet — never a contact from the body.
    const [wallet] = await db
      .select()
      .from(wallets)
      .where(
        and(sql`lower(${wallets.address}) = ${address.toLowerCase()}`, eq(wallets.ownerType, "user")),
      );
    if (!wallet) return reply.code(400).send({ error: "Not enough DYNEXA — you have 0." });

    // Claim the charge and debit in one transaction; both updates are conditional,
    // so concurrent requests cannot pay twice or take a balance below zero.
    try {
      await db.transaction(async (tx) => {
        const taken = await tx
          .update(posCharges)
          .set({ status: "paid", payerUserId: wallet.ownerId, paidAt: new Date() })
          .where(and(eq(posCharges.id, charge.id), eq(posCharges.status, "pending")))
          .returning({ id: posCharges.id });
        if (!taken.length) throw new PayError(409, "This charge was already paid.");
        const debited = await tx
          .update(users)
          .set({ dynexaBalance: sql`${users.dynexaBalance} - ${charge.amountDynexa}::numeric` })
          .where(and(eq(users.id, wallet.ownerId), gte(users.dynexaBalance, charge.amountDynexa)))
          .returning({ id: users.id });
        if (!debited.length) throw new PayError(400, "Not enough DYNEXA.");
        await tx.insert(dynexaLedger).values({
          userId: wallet.ownerId,
          delta: String(-Number(charge.amountDynexa)),
          reason: "pos_redeem",
          chargeId: charge.id,
        });
      });
    } catch (e) {
      if (e instanceof PayError) return reply.code(e.status).send({ error: e.message });
      throw e;
    }

    return { status: "paid", amountDynexa: charge.amountDynexa };
  });
}

class PayError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
