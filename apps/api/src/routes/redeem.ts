import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { requireMember, requireUser } from "../lib/auth.js";
import { redeemGift } from "../lib/chain.js";
import { env } from "../lib/env.js";
import { recordAudit } from "../lib/audit.js";
import { HttpError } from "../lib/errors.js";

const { campaigns, giftTokenIssuances, redemptions, blockchainTransactions } = schema;

export async function redeemRoutes(app: FastifyInstance) {
  // POS: redeem a gift by its code.
  app.post("/redeem", async (req, reply) => {
    await requireUser(req);
    const { code } = z.object({ code: z.string().min(3) }).parse(req.body);
    if (!env.giftTokenAddress) return reply.code(500).send({ error: "GIFT_TOKEN_ADDRESS not set" });

    const issuance = await db.query.giftTokenIssuances.findFirst({
      where: eq(giftTokenIssuances.redemptionCode, code),
    });
    const campaign = issuance
      ? await db.query.campaigns.findFirst({ where: eq(campaigns.id, issuance.campaignId) })
      : undefined;
    if (!issuance || !campaign) return reply.code(404).send({ error: "Unknown gift code." });
    // Only the company that issued a gift can redeem (and burn) it.
    const { session } = await requireMember(req, campaign.businessId).catch((e) => {
      throw e instanceof HttpError && e.statusCode === 404 ? new HttpError(404, "Unknown gift code.") : e;
    });
    if (issuance.status === "redeemed") {
      await db.insert(redemptions).values({
        issuanceId: issuance.id,
        code,
        status: "rejected",
        reason: "This gift was already redeemed.",
      });
      return reply.code(409).send({ status: "rejected", reason: "This gift was already redeemed." });
    }

    const txHash = await redeemGift(
      env.giftTokenAddress,
      BigInt(issuance.tokenId),
      issuance.toAddress as `0x${string}`,
    );

    const [tx] = await db
      .insert(blockchainTransactions)
      .values({ chainId: 5042002, hash: txHash, kind: "redeem", status: "confirmed", confirmedAt: new Date() })
      .returning();
    await db
      .update(giftTokenIssuances)
      .set({ status: "redeemed" })
      .where(eq(giftTokenIssuances.id, issuance.id));
    await db.insert(redemptions).values({
      issuanceId: issuance.id,
      operatorUserId: session.user.id,
      code,
      status: "success",
      txId: tx.id,
    });
    await recordAudit({
      businessId: campaign.businessId,
      actorType: "user",
      actorId: session.user.id,
      action: "gift.redeemed",
      subjectType: "gift_issuance",
      subjectId: issuance.id,
      data: { txHash },
    });

    return { status: "success", tokenId: issuance.tokenId, txHash };
  });
}
