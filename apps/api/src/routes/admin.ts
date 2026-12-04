import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { recordAudit } from "../lib/audit.js";
import { requirePlatformAdmin } from "../lib/auth.js";
import { HttpError } from "../lib/errors.js";
import { addMember, memberBody } from "./companies.js";

const { platformSettings, businesses } = schema;

/** Global kill switch — one row, id "global". Checked by the reward agent before every payout. */
export async function isPlatformPaused(): Promise<boolean> {
  const row = await db.query.platformSettings.findFirst({ where: eq(platformSettings.id, "global") });
  return row?.paused ?? false;
}

const params = z.object({ companyId: z.string().uuid() });

async function findCompany(companyId: string) {
  const b = await db.query.businesses.findFirst({ where: eq(businesses.id, companyId) });
  if (!b) throw new HttpError(404, "Company not found.");
  return b;
}

export async function adminRoutes(app: FastifyInstance) {
  app.get("/admin/kill-switch", async () => ({ paused: await isPlatformPaused() }));

  app.post("/admin/kill-switch", async (req) => {
    const session = await requirePlatformAdmin(req);
    const { paused } = z.object({ paused: z.boolean() }).parse(req.body);
    await db
      .insert(platformSettings)
      .values({ id: "global", paused })
      .onConflictDoUpdate({ target: platformSettings.id, set: { paused } });
    await recordAudit({
      actorType: "user",
      actorId: session.user.id,
      action: "platform.kill_switch",
      data: { paused },
    });
    return { paused };
  });

  app.get("/admin/companies", async (req) => {
    await requirePlatformAdmin(req);
    const rows = await db.select().from(businesses).orderBy(desc(businesses.createdAt));
    return rows.map((b) => ({
      id: b.id,
      name: b.name,
      country: b.country,
      taxId: b.taxId,
      verified: Boolean(b.verifiedAt),
    }));
  });

  app.post("/admin/companies/:companyId/verify", async (req) => {
    const session = await requirePlatformAdmin(req);
    const { companyId } = params.parse(req.params);
    const { verified } = z.object({ verified: z.boolean() }).parse(req.body);
    await findCompany(companyId);
    await db
      .update(businesses)
      .set({ verifiedAt: verified ? new Date() : null })
      .where(eq(businesses.id, companyId));
    await recordAudit({
      businessId: companyId,
      actorType: "platform_admin",
      actorId: session.user.id,
      action: "company.verification",
      data: { verified },
    });
    return { verified };
  });

  // Gives a company created before sign-in existed its first member.
  app.post("/admin/companies/:companyId/members", async (req) => {
    const session = await requirePlatformAdmin(req);
    const { companyId } = params.parse(req.params);
    const body = memberBody.parse(req.body);
    await findCompany(companyId);
    return addMember(companyId, body.email, body.role, session.user.id);
  });
}
