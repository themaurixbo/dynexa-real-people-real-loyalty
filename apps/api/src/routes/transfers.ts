import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import {
  sendUsdc,
  transferEscrow,
  transferGiftFromEscrow,
  UnconfirmedTxError,
  usdc,
  verifyGiftTransfer,
  verifyUsdcTransfer,
} from "../lib/chain.js";
import { requireUser, requireWallet } from "../lib/auth.js";
import { env } from "../lib/env.js";
import { depositMessage, signedBy } from "../lib/signatures.js";

const { p2pTransfers, giftTokenIssuances, users, wallets } = schema;

/** A signed-in account behind this email or phone, with a wallet Privy vouches for. */
async function verifiedRecipient(contact: string) {
  const key = contact.trim().toLowerCase();
  const [row] = await db
    .select({ user: users, wallet: wallets })
    .from(users)
    .innerJoin(wallets, and(eq(wallets.ownerId, users.id), eq(wallets.ownerType, "user")))
    .where(
      and(
        isNotNull(users.authId),
        isNotNull(wallets.verifiedAt),
        or(sql`lower(${users.email}) = ${key}`, sql`lower(${users.privyUserId}) = ${key}`),
      ),
    )
    .orderBy(wallets.createdAt)
    .limit(1);
  return row;
}

function genCode() {
  return randomBytes(5).toString("hex").toUpperCase();
}

const signature = z.string().regex(/^0x[a-fA-F0-9]+$/);
const NOT_YOURS = "Sign with the wallet that made the deposit.";

/**
 * Flip pending -> claimed before any money moves, so a link pays out once. The
 * flag is released only when we know nothing happened on-chain.
 */
async function payOutOnce(id: string, pay: () => Promise<`0x${string}`>) {
  const taken = await db
    .update(p2pTransfers)
    .set({ status: "claimed", claimedAt: new Date() })
    .where(and(eq(p2pTransfers.id, id), eq(p2pTransfers.status, "pending")))
    .returning({ id: p2pTransfers.id });
  if (!taken.length) return null;
  try {
    return await pay();
  } catch (e) {
    if (e instanceof UnconfirmedTxError) {
      await db.update(p2pTransfers).set({ toTxHash: e.txHash }).where(eq(p2pTransfers.id, id));
    } else {
      await db
        .update(p2pTransfers)
        .set({ status: "pending", claimedAt: null })
        .where(eq(p2pTransfers.id, id));
    }
    throw e;
  }
}

/**
 * Send USDC or a GiftToken to a friend by link, no wallet needed on their
 * end yet. The sender's own wallet moves the asset to the escrow first
 * (client-side); this just verifies that transfer and issues a claim code.
 * A friend opens the link, logs in (Privy creates their wallet if they don't
 * have one), and claims — the escrow sends the asset to their new address.
 */
export async function transferRoutes(app: FastifyInstance) {
  app.post("/transfers", async (req, reply) => {
    await requireUser(req);
    const body = z
      .object({
        fromAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
        toContact: z.string().optional(),
        amountUsdc: z.string().regex(/^\d{1,7}(\.\d{1,6})?$/),
        fromTxHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
        signature,
        note: z.string().max(140).optional(),
      })
      .parse(req.body);

    const { user: sender } = await requireWallet(req, body.fromAddress);

    const proof = depositMessage(body.fromTxHash, body.toContact);
    if (!(await signedBy(body.fromAddress, proof, body.signature))) {
      return reply.code(401).send({ error: NOT_YOURS });
    }

    const existing = await db.query.p2pTransfers.findFirst({
      where: eq(p2pTransfers.fromTxHash, body.fromTxHash),
    });
    if (existing) {
      if (existing.fromAddress.toLowerCase() !== body.fromAddress.toLowerCase()) {
        return reply.code(401).send({ error: NOT_YOURS });
      }
      return { code: existing.code, amountUsdc: existing.amountUsdc };
    }

    const amount = usdc(body.amountUsdc);
    const ok = await verifyUsdcTransfer(body.fromTxHash as `0x${string}`, {
      from: body.fromAddress as `0x${string}`,
      to: transferEscrow,
      amount,
    });
    if (!ok) {
      return reply.code(400).send({ error: "Could not verify that USDC transfer on Arc." });
    }

    const code = genCode();
    const [row] = await db
      .insert(p2pTransfers)
      .values({
        code,
        kind: "usdc",
        fromUserId: sender.id,
        fromAddress: body.fromAddress,
        toContact: body.toContact,
        amountUsdc: body.amountUsdc,
        note: body.note,
        fromTxHash: body.fromTxHash,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) return reply.code(409).send({ error: "That deposit already has a link." });

    // Direct send: if the contact already has a real Privy wallet, deliver right away.
    if (body.toContact) {
      const recipient = await verifiedRecipient(body.toContact);
      if (recipient) {
        const { user: toUser, wallet: w } = recipient;
        const txHash = await payOutOnce(row.id, () => sendUsdc(w.address as `0x${string}`, amount));
        await db
          .update(p2pTransfers)
          .set({ toAddress: w.address, toUserId: toUser.id, toTxHash: txHash })
          .where(eq(p2pTransfers.id, row.id));
        return { code, amountUsdc: body.amountUsdc, autoDelivered: { toAddress: w.address, txHash: txHash! } };
      }
    }

    return { code, amountUsdc: body.amountUsdc };
  });

  app.get("/transfers/:code", async (req, reply) => {
    const { code } = req.params as { code: string };
    const t = await db.query.p2pTransfers.findFirst({
      where: eq(p2pTransfers.code, code.toUpperCase()),
    });
    if (!t || t.kind !== "usdc") return reply.code(404).send({ error: "Gift link not found." });
    return { code: t.code, amountUsdc: t.amountUsdc, note: t.note, status: t.status };
  });

  app.post("/transfers/:code/claim", async (req, reply) => {
    await requireUser(req);
    const { code } = req.params as { code: string };
    const body = z
      .object({
        address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
      })
      .parse(req.body);
    const { user: toUser } = await requireWallet(req, body.address);

    const t = await db.query.p2pTransfers.findFirst({
      where: eq(p2pTransfers.code, code.toUpperCase()),
    });
    if (!t || t.kind !== "usdc" || !t.amountUsdc) {
      return reply.code(404).send({ error: "Gift link not found." });
    }
    if (t.status !== "pending") {
      return reply.code(409).send({ error: `This gift link was already ${t.status}.` });
    }

    const amount = usdc(t.amountUsdc);
    const txHash = await payOutOnce(t.id, () => sendUsdc(body.address as `0x${string}`, amount));
    if (!txHash) return reply.code(409).send({ error: "This gift link was already claimed." });
    await db
      .update(p2pTransfers)
      .set({
        status: "claimed",
        toAddress: body.address,
        toUserId: toUser.id,
        toTxHash: txHash,
        claimedAt: new Date(),
      })
      .where(eq(p2pTransfers.id, t.id));

    return { status: "claimed", amountUsdc: t.amountUsdc, txHash };
  });

  // --- gift-token version: same link + claim pattern, moves an ERC-1155 instead of USDC ---

  app.post("/gift-transfers", async (req, reply) => {
    await requireUser(req);
    if (!env.giftTokenAddress) return reply.code(500).send({ error: "GIFT_TOKEN_ADDRESS not set" });
    const body = z
      .object({
        issuanceId: z.string().uuid(),
        fromAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
        fromTxHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
        signature,
        toContact: z.string().optional(),
        note: z.string().max(140).optional(),
      })
      .parse(req.body);

    const { user: sender } = await requireWallet(req, body.fromAddress);

    const proof = depositMessage(body.fromTxHash, body.toContact);
    if (!(await signedBy(body.fromAddress, proof, body.signature))) {
      return reply.code(401).send({ error: NOT_YOURS });
    }

    const existing = await db.query.p2pTransfers.findFirst({
      where: eq(p2pTransfers.fromTxHash, body.fromTxHash),
    });
    if (existing) {
      if (existing.fromAddress.toLowerCase() !== body.fromAddress.toLowerCase()) {
        return reply.code(401).send({ error: NOT_YOURS });
      }
      return { code: existing.code };
    }

    const issuance = await db.query.giftTokenIssuances.findFirst({
      where: eq(giftTokenIssuances.id, body.issuanceId),
    });
    if (!issuance || issuance.toAddress.toLowerCase() !== body.fromAddress.toLowerCase()) {
      return reply.code(400).send({ error: "You don't hold that gift." });
    }
    if (issuance.status === "redeemed") {
      return reply.code(409).send({ error: "This gift was already redeemed." });
    }

    const ok = await verifyGiftTransfer(body.fromTxHash as `0x${string}`, env.giftTokenAddress, {
      tokenId: BigInt(issuance.tokenId),
      from: body.fromAddress as `0x${string}`,
      to: transferEscrow,
    });
    if (!ok) return reply.code(400).send({ error: "Could not verify that transfer on Arc." });

    const code = genCode();
    const [row] = await db
      .insert(p2pTransfers)
      .values({
        code,
        kind: "gift",
        fromUserId: sender.id,
        fromAddress: body.fromAddress,
        toContact: body.toContact,
        giftTokenId: issuance.tokenId,
        giftIssuanceId: issuance.id,
        note: body.note,
        fromTxHash: body.fromTxHash,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) return reply.code(409).send({ error: "That deposit already has a link." });
    // the token now sits with the escrow, not the sender
    await db
      .update(giftTokenIssuances)
      .set({ toAddress: transferEscrow })
      .where(eq(giftTokenIssuances.id, issuance.id));

    // Direct send: if the contact already has a real Privy wallet, deliver right away.
    if (body.toContact) {
      const recipient = await verifiedRecipient(body.toContact);
      if (recipient) {
        const { user: toUser, wallet: w } = recipient;
        const giftToken = env.giftTokenAddress;
        const txHash = await payOutOnce(row.id, () =>
          transferGiftFromEscrow(giftToken, BigInt(issuance.tokenId), w.address as `0x${string}`),
        );
        await db
          .update(giftTokenIssuances)
          .set({ toAddress: w.address })
          .where(eq(giftTokenIssuances.id, issuance.id));
        await db
          .update(p2pTransfers)
          .set({ toAddress: w.address, toUserId: toUser.id, toTxHash: txHash })
          .where(eq(p2pTransfers.id, row.id));
        return { code, autoDelivered: { toAddress: w.address, txHash: txHash! } };
      }
    }

    return { code };
  });

  app.get("/gift-transfers/:code", async (req, reply) => {
    const { code } = req.params as { code: string };
    const t = await db.query.p2pTransfers.findFirst({
      where: eq(p2pTransfers.code, code.toUpperCase()),
    });
    if (!t || t.kind !== "gift") return reply.code(404).send({ error: "Gift link not found." });
    const issuance = t.giftIssuanceId
      ? await db.query.giftTokenIssuances.findFirst({ where: eq(giftTokenIssuances.id, t.giftIssuanceId) })
      : undefined;
    const campaign = issuance
      ? await db.query.campaigns.findFirst({ where: eq(schema.campaigns.id, issuance.campaignId) })
      : undefined;
    return {
      code: t.code,
      note: t.note,
      status: t.status,
      campaignName: campaign?.name ?? "Gift",
    };
  });

  app.post("/gift-transfers/:code/claim", async (req, reply) => {
    await requireUser(req);
    if (!env.giftTokenAddress) return reply.code(500).send({ error: "GIFT_TOKEN_ADDRESS not set" });
    const { code } = req.params as { code: string };
    const body = z
      .object({
        address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
      })
      .parse(req.body);
    const { user: toUser } = await requireWallet(req, body.address);

    const t = await db.query.p2pTransfers.findFirst({
      where: eq(p2pTransfers.code, code.toUpperCase()),
    });
    if (!t || t.kind !== "gift" || !t.giftTokenId) {
      return reply.code(404).send({ error: "Gift link not found." });
    }
    if (t.status !== "pending") {
      return reply.code(409).send({ error: `This gift link was already ${t.status}.` });
    }

    const giftToken = env.giftTokenAddress;
    const tokenId = BigInt(t.giftTokenId);
    const txHash = await payOutOnce(t.id, () =>
      transferGiftFromEscrow(giftToken, tokenId, body.address as `0x${string}`),
    );
    if (!txHash) return reply.code(409).send({ error: "This gift link was already claimed." });
    if (t.giftIssuanceId) {
      await db
        .update(giftTokenIssuances)
        .set({ toAddress: body.address })
        .where(eq(giftTokenIssuances.id, t.giftIssuanceId));
    }
    await db
      .update(p2pTransfers)
      .set({
        status: "claimed",
        toAddress: body.address,
        toUserId: toUser.id,
        toTxHash: txHash,
        claimedAt: new Date(),
      })
      .where(eq(p2pTransfers.id, t.id));

    return { status: "claimed", txHash };
  });
}
