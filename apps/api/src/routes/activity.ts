import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "../db/client.js";
import { requireUser } from "../lib/auth.js";

const {
  claims,
  campaigns,
  giftTokenIssuances,
  redemptions,
  p2pTransfers,
  dynexaLedger,
  businesses,
  posCharges,
} = schema;

export interface ActivityItem {
  id: string;
  type:
    | "usdc_won"
    | "gift_won"
    | "gift_redeemed"
    | "usdc_sent"
    | "usdc_received"
    | "gift_sent"
    | "gift_received"
    | "dynexa_won"
    | "dynexa_spent";
  label: string;
  amountUsdc?: string;
  amountDynexa?: string;
  txHash?: string;
  at: string;
}

/** One combined timeline: rewards won, gifts redeemed, USDC/gifts sent or received by link. */
export async function activityRoutes(app: FastifyInstance) {
  app.get("/activity", async (req) => {
    const { user, wallets } = await requireUser(req);
    const mine = wallets.length ? wallets : [""];
    const items: ActivityItem[] = [];

    const paidClaims = await db
      .select({ claim: claims, campaign: campaigns })
      .from(claims)
      .innerJoin(campaigns, eq(claims.campaignId, campaigns.id))
      .where(and(eq(claims.userId, user.id), eq(claims.status, "paid")))
      .orderBy(desc(claims.decidedAt));

    for (const { claim, campaign } of paidClaims) {
      const at = (claim.decidedAt ?? claim.createdAt).toISOString();
      if (campaign.rewardMode === "dynexa") continue; // listed from the ledger below
      if (campaign.rewardMode === "gift") {
        items.push({ id: claim.id, type: "gift_won", label: `Won: ${campaign.name}`, at });
      } else {
        items.push({
          id: claim.id,
          type: "usdc_won",
          label: `Earned ${Number(claim.cashAmountUsdc)} USDC — ${campaign.name}`,
          amountUsdc: claim.cashAmountUsdc ?? undefined,
          at,
        });
      }
    }

    const redeemedRows = await db
      .select({ redemption: redemptions, issuance: giftTokenIssuances })
      .from(redemptions)
      .innerJoin(giftTokenIssuances, eq(redemptions.issuanceId, giftTokenIssuances.id))
      .where(and(inArray(sql`lower(${giftTokenIssuances.toAddress})`, mine), eq(redemptions.status, "success")));

    for (const { redemption, issuance } of redeemedRows) {
      items.push({
        id: redemption.id,
        type: "gift_redeemed",
        label: `Redeemed gift #${issuance.tokenId}`,
        at: redemption.createdAt.toISOString(),
      });
    }

    const ledgerRows = await db
      .select({ entry: dynexaLedger, charge: posCharges, business: businesses })
      .from(dynexaLedger)
      .leftJoin(posCharges, eq(dynexaLedger.chargeId, posCharges.id))
      .leftJoin(businesses, eq(posCharges.businessId, businesses.id))
      .where(eq(dynexaLedger.userId, user.id));

    for (const { entry, business } of ledgerRows) {
      const isEarn = Number(entry.delta) >= 0;
      items.push({
        id: entry.id,
        type: isEarn ? "dynexa_won" : "dynexa_spent",
        label: isEarn
          ? `Earned ${Number(entry.delta)} DYNEXA`
          : `Spent ${Math.abs(Number(entry.delta))} DYNEXA at ${business?.name ?? "a business"}`,
        amountDynexa: entry.delta,
        at: entry.createdAt.toISOString(),
      });
    }

    const sent = await db
      .select()
      .from(p2pTransfers)
      .where(and(inArray(sql`lower(${p2pTransfers.fromAddress})`, mine), eq(p2pTransfers.status, "claimed")));
    for (const t of sent) {
      items.push({
        id: t.id,
        type: t.kind === "gift" ? "gift_sent" : "usdc_sent",
        label:
          t.kind === "gift" ? "Sent a gift to a friend" : `Sent ${Number(t.amountUsdc)} USDC to a friend`,
        amountUsdc: t.amountUsdc ?? undefined,
        txHash: t.fromTxHash,
        at: (t.claimedAt ?? t.createdAt).toISOString(),
      });
    }

    const received = await db
      .select()
      .from(p2pTransfers)
      .where(and(inArray(sql`lower(${p2pTransfers.toAddress})`, mine), eq(p2pTransfers.status, "claimed")));
    for (const t of received) {
      items.push({
        id: t.id,
        type: t.kind === "gift" ? "gift_received" : "usdc_received",
        label:
          t.kind === "gift"
            ? "Received a gift from a friend"
            : `Received ${Number(t.amountUsdc)} USDC from a friend`,
        amountUsdc: t.amountUsdc ?? undefined,
        txHash: t.toTxHash ?? undefined,
        at: (t.claimedAt ?? t.createdAt).toISOString(),
      });
    }

    items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return items.slice(0, 30);
  });
}
