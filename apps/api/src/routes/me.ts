import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { db, schema } from "../db/client.js";
import { requireUser } from "../lib/auth.js";

const { businesses, businessMembers } = schema;

export async function meRoutes(app: FastifyInstance) {
  app.get("/me", async (req) => {
    const session = await requireUser(req);
    const companies = await db
      .select({ business: businesses, role: businessMembers.role })
      .from(businessMembers)
      .innerJoin(businesses, eq(businessMembers.businessId, businesses.id))
      .where(eq(businessMembers.userId, session.user.id))
      .orderBy(businesses.name);
    return {
      userId: session.user.id,
      email: session.emails[0] ?? null,
      isPlatformAdmin: session.isPlatformAdmin,
      companies: companies.map((c) => ({
        id: c.business.id,
        name: c.business.name,
        slug: c.business.slug,
        role: c.role,
        verified: Boolean(c.business.verifiedAt),
        requireSecondPerson: c.business.requireSecondPerson,
      })),
    };
  });
}
