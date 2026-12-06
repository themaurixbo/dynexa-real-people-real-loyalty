import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { keccak256, toHex } from "viem";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import {
  creditDynexaAndRecord,
  mintGiftAndRecord,
  payAndRecord,
  runRewardClaim,
} from "../agent/reward-agent.js";
import { APPROVERS, assertVerified, requireMember, requireUser, requireWallet } from "../lib/auth.js";
import { UnconfirmedTxError } from "../lib/chain.js";
import { HttpError } from "../lib/errors.js";
import { limit } from "../lib/limits.js";

const { claims, campaigns, users, payouts, giftTokenIssuances, blockchainTransactions } = schema;

const claimBody = z.object({
  campaignId: z.string().uuid(),
  customerAddress: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/)
    .optional(),
  evidenceUrl: z.string().url().optional(),
  evidenceText: z.string().optional(),
  receiptRef: z.string().min(1),
  referralCode: z.string().optional(),
  invoiceAmountBs: z
    .string()
    .regex(/^\d{1,7}(\.\d{1,2})?$/, "Invoice total must be a number like 112 or 112.50")
    .refine((v) => Number(v) > 0, "Invoice total must be above 0")
    .optional(),
});

export async function claimRoutes(app: FastifyInstance) {
  app.post("/claims", async (req, reply) => {
    const caller = await requireUser(req);
    // Every claim costs a model call and a verifier fee.
    limit(`claim:${caller.user.id}`, 6, 10 * 60_000);
    limit("claim:all", 300, 60 * 60_000);
    const body = claimBody.parse(req.body);
    const session = body.customerAddress
      ? await requireWallet(req, body.customerAddress)
      : caller;
    try {
      return await runRewardClaim({ ...body, userId: session.user.id } as Parameters<typeof runRewardClaim>[0]);
    } catch (e) {
      req.log.error(e);
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.get("/claims", async (req) => {
    const { businessId, campaignId, status } = z
      .object({
        businessId: z.string().uuid(),
        campaignId: z.string().uuid().optional(),
        status: z.enum(["pending", "approved", "rejected", "paid", "failed"]).optional(),
      })
      .parse(req.query);
    await requireMember(req, businessId);
    const own = db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.businessId, businessId));
    const conditions = [
      inArray(claims.campaignId, own),
      campaignId ? eq(claims.campaignId, campaignId) : undefined,
      status ? eq(claims.status, status) : undefined,
    ].filter((c): c is NonNullable<typeof c> => Boolean(c));
    const rows = await db.select().from(claims).where(and(...conditions)).orderBy(desc(claims.createdAt));
    return attachTxHashes(rows);
  });

  // Business approves a claim that was over the auto-approval amount.
  app.post("/claims/:id/approve", async (req, reply) => {
    const { claim, campaign, business } = await reviewable(req);
    assertVerified(business);
    const user = await db.query.users.findFirst({ where: eq(users.id, claim.userId) });
    if (!user) return reply.code(404).send({ error: "not found" });

    const [receipt] = await db
      .select()
      .from(schema.receipts)
      .where(
        and(
          eq(schema.receipts.campaignId, campaign.id),
          eq(schema.receipts.userId, user.id),
        ),
      );
    const [verification] = await db
      .select()
      .from(schema.worldVerifications)
      .where(eq(schema.worldVerifications.userId, user.id));
    const refs = {
      nullifierHash: keccak256(toHex(verification?.nullifierHash ?? `stub:${user.id}`)),
      receiptHash: receipt?.receiptHash
        ? (receipt.receiptHash as `0x${string}`)
        : keccak256(toHex("manual-approval")),
    };

    // Take the claim before paying, so two approvals cannot both pay it.
    const taken = await db
      .update(claims)
      .set({ status: "approved" })
      .where(and(eq(claims.id, claim.id), eq(claims.status, "pending")))
      .returning({ id: claims.id });
    if (!taken.length) return reply.code(409).send({ error: "claim is no longer pending" });

    try {
      if (campaign.rewardMode === "dynexa") {
        await creditDynexaAndRecord(claim.id, user, claim.dynexaAmount!);
        return { status: "paid" };
      }
      const pay = campaign.rewardMode === "gift" ? mintGiftAndRecord : payAndRecord;
      const { txHash } = await pay(claim.id, campaign, user, refs);
      return { status: "paid", txHash };
    } catch (e) {
      if (!(e instanceof UnconfirmedTxError)) {
        await db.update(claims).set({ status: "pending" }).where(eq(claims.id, claim.id));
      }
      throw e;
    }
  });

  // Business rejects a claim that was over the auto-approval amount.
  app.post("/claims/:id/reject", async (req, reply) => {
    const { reason } = z.object({ reason: z.string().default("Rejected by the business.") }).parse(
      req.body ?? {},
    );
    const { claim } = await reviewable(req);
    const rejected = await db
      .update(claims)
      .set({ status: "rejected", rejectionReason: reason, decidedAt: new Date() })
      .where(and(eq(claims.id, claim.id), eq(claims.status, "pending")))
      .returning({ id: claims.id });
    if (!rejected.length) return reply.code(409).send({ error: "claim is no longer pending" });
    return { status: "rejected", reason };
  });
}

/** A pending claim the caller is allowed to decide: their company's, and not their own. */
async function reviewable(req: FastifyRequest) {
  const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
  const claim = await db.query.claims.findFirst({ where: eq(claims.id, id) });
  const campaign = claim
    ? await db.query.campaigns.findFirst({ where: eq(campaigns.id, claim.campaignId) })
    : undefined;
  if (!claim || !campaign) {
    await requireUser(req);
    throw new HttpError(404, "Claim not found.");
  }
  const { session, business } = await requireMember(req, campaign.businessId, APPROVERS);
  if (business.requireSecondPerson && claim.userId === session.user.id) {
    throw new HttpError(403, "Someone else has to decide your own claim.");
  }
  if (claim.status !== "pending") throw new HttpError(409, `claim is ${claim.status}`);
  return { claim, campaign, business };
}

/** Adds the on-chain tx hash to each paid claim, for the dashboard's history table. */
async function attachTxHashes(rows: (typeof claims.$inferSelect)[]) {
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return rows;

  const [payoutRows, giftRows] = await Promise.all([
    db.select().from(payouts).where(inArray(payouts.claimId, ids)),
    db.select().from(giftTokenIssuances).where(inArray(giftTokenIssuances.claimId, ids)),
  ]);
  const txIds = [
    ...payoutRows.map((p) => p.txId),
    ...giftRows.map((g) => g.txId),
  ].filter((id): id is string => Boolean(id));
  const txRows = txIds.length
    ? await db.select().from(blockchainTransactions).where(inArray(blockchainTransactions.id, txIds))
    : [];
  const txById = new Map(txRows.map((t) => [t.id, t.hash]));
  const hashByClaim = new Map<string, string>();
  for (const p of payoutRows) {
    if (p.txId && txById.get(p.txId)) hashByClaim.set(p.claimId, txById.get(p.txId)!);
  }
  for (const g of giftRows) {
    if (g.txId && txById.get(g.txId)) hashByClaim.set(g.claimId, txById.get(g.txId)!);
  }
  return rows.map((r) => ({ ...r, txHash: hashByClaim.get(r.id) }));
}
