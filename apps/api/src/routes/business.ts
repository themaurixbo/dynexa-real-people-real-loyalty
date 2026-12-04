import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { assertVerified, MANAGERS, requireMember, requireUser } from "../lib/auth.js";
import { businessSendRaw, businessSendUsdc, createBusinessWallet, privyConfigured } from "../lib/privy.js";

const { businesses, campaigns } = schema;

const company = z.object({ businessId: z.string().uuid() });

/** The business wallet holds funds: managers of a verified company only. */
async function treasurer(req: FastifyRequest, businessId: string) {
  const { business } = await requireMember(req, businessId, MANAGERS);
  assertVerified(business);
  return business;
}

export async function businessRoutes(app: FastifyInstance) {
  // Create (once) the Privy server wallet for the business, with the policy attached.
  app.post("/business/wallet", async (req, reply) => {
    await requireUser(req);
    const { businessId } = company.parse(req.body);
    const b = await treasurer(req, businessId);
    if (!privyConfigured()) return reply.code(503).send({ error: "Privy not configured" });
    if (b.privyWalletId) {
      return { walletId: b.privyWalletId, address: b.walletAddress, existed: true };
    }
    const w = await createBusinessWallet();
    await db
      .update(businesses)
      .set({ privyWalletId: w.id, walletAddress: w.address })
      .where(eq(businesses.id, b.id));
    return { walletId: w.id, address: w.address, existed: false };
  });

  app.get("/business/wallet", async (req) => {
    const { businessId } = company.parse(req.query);
    const { business: b } = await requireMember(req, businessId);
    return { walletId: b.privyWalletId, address: b.walletAddress };
  });

  // B2B treasury operation: the business Privy wallet funds a campaign treasury.
  app.post("/business/fund", async (req, reply) => {
    await requireUser(req);
    const { campaignId, amountUsdc, businessId } = company
      .extend({ campaignId: z.string().uuid(), amountUsdc: z.string() })
      .parse(req.body);
    const b = await treasurer(req, businessId);
    if (!b.privyWalletId) return reply.code(400).send({ error: "no business wallet" });
    const c = await db.query.campaigns.findFirst({ where: eq(campaigns.id, campaignId) });
    if (!c?.treasuryAddress || c.businessId !== b.id) {
      return reply.code(404).send({ error: "campaign not found" });
    }

    try {
      const { hash } = await businessSendUsdc(
        b.privyWalletId,
        c.treasuryAddress as `0x${string}`,
        amountUsdc,
      );
      return { hash };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Demo: the business wallet tries to send to a non-allowlisted address -> Privy denies.
  app.post("/business/policy-test", async (req, reply) => {
    await requireUser(req);
    const { to, businessId } = company
      .extend({ to: z.string().regex(/^0x[a-fA-F0-9]{40}$/) })
      .parse(req.body);
    const b = await treasurer(req, businessId);
    if (!b.privyWalletId) return reply.code(400).send({ error: "no business wallet" });
    try {
      const { hash } = await businessSendRaw(b.privyWalletId, to as `0x${string}`, 1n);
      return { blocked: false, hash };
    } catch (e) {
      return { blocked: true, reason: (e as Error).message };
    }
  });
}
