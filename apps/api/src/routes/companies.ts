import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, schema } from "../db/client.js";
import { recordAudit } from "../lib/audit.js";
import { MANAGERS, requireMember, requireUser, type Role } from "../lib/auth.js";
import { HttpError } from "../lib/errors.js";

const { businesses, businessMembers, memberInvites, users, auditEvents } = schema;

/** "dynexa" owns the platform's own welcome campaign. */
const RESERVED = ["dynexa"];

export const slugify = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export const memberBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["owner", "admin", "operator", "approver"]),
});

/** Adds someone by email now if they have signed in, otherwise when they first do. */
export async function addMember(businessId: string, email: string, role: Role, invitedBy: string) {
  const existing = await db.query.users.findFirst({
    where: and(sql`lower(${users.email}) = ${email}`, sql`${users.authId} is not null`),
  });
  if (!existing) {
    await db
      .insert(memberInvites)
      .values({ businessId, email, role, invitedBy })
      .onConflictDoUpdate({ target: [memberInvites.businessId, memberInvites.email], set: { role } });
  } else {
    await db.transaction(async (tx) => {
      await tx
        .insert(businessMembers)
        .values({ businessId, userId: existing.id, role })
        .onConflictDoUpdate({
          target: [businessMembers.businessId, businessMembers.userId],
          set: { role },
        });
      await assertHasOwner(tx, businessId);
    });
  }
  await recordAudit({
    businessId,
    actorType: "user",
    actorId: invitedBy,
    action: existing ? "member.added" : "member.invited",
    data: { email, role },
  });
  return { status: existing ? "added" : "invited" };
}

/** Rolls the surrounding transaction back if it would leave a company unowned. */
async function assertHasOwner(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], businessId: string) {
  const owner = await tx.query.businessMembers.findFirst({
    where: and(eq(businessMembers.businessId, businessId), eq(businessMembers.role, "owner")),
  });
  if (!owner) throw new HttpError(409, "A company needs at least one owner.");
}

export async function companyRoutes(app: FastifyInstance) {
  app.post("/companies", async (req) => {
    const session = await requireUser(req);
    const body = z
      .object({
        name: z.string().trim().min(2).max(120),
        country: z.string().trim().max(60).optional(),
        taxId: z.string().trim().max(40).optional(),
      })
      .parse(req.body);
    const slug = slugify(body.name);
    if (!slug || RESERVED.includes(slug)) throw new HttpError(409, "That company name is not available.");

    return db.transaction(async (tx) => {
      const [business] = await tx
        .insert(businesses)
        .values({ ...body, slug })
        .onConflictDoNothing()
        .returning();
      // An existing company is never handed to whoever types its name.
      if (!business) throw new HttpError(409, "That company name is not available.");
      await tx
        .insert(businessMembers)
        .values({ businessId: business.id, userId: session.user.id, role: "owner" });
      await recordAudit(
        {
          businessId: business.id,
          actorType: "user",
          actorId: session.user.id,
          action: "company.created",
          subjectType: "company",
          subjectId: business.id,
        },
        tx,
      );
      return { id: business.id, name: business.name, slug: business.slug };
    });
  });

  app.patch("/companies/:companyId", async (req) => {
    const { companyId } = z.object({ companyId: z.string().uuid() }).parse(req.params);
    const { session } = await requireMember(req, companyId, ["owner"]);
    const { requireSecondPerson } = z.object({ requireSecondPerson: z.boolean() }).parse(req.body);
    await db.update(businesses).set({ requireSecondPerson }).where(eq(businesses.id, companyId));
    await recordAudit({
      businessId: companyId,
      actorType: "user",
      actorId: session.user.id,
      action: "company.second_person_rule",
      data: { requireSecondPerson },
    });
    return { requireSecondPerson };
  });

  app.get("/companies/:companyId/members", async (req) => {
    const { companyId } = z.object({ companyId: z.string().uuid() }).parse(req.params);
    await requireMember(req, companyId);
    const members = await db
      .select({ userId: users.id, email: users.email, role: businessMembers.role })
      .from(businessMembers)
      .innerJoin(users, eq(businessMembers.userId, users.id))
      .where(eq(businessMembers.businessId, companyId));
    const invites = await db
      .select({ id: memberInvites.id, email: memberInvites.email, role: memberInvites.role })
      .from(memberInvites)
      .where(eq(memberInvites.businessId, companyId));
    return { members, invites };
  });

  app.post("/companies/:companyId/members", async (req) => {
    const { companyId } = z.object({ companyId: z.string().uuid() }).parse(req.params);
    const { session, role } = await requireMember(req, companyId, MANAGERS);
    const body = memberBody.parse(req.body);
    if (role !== "owner") {
      if (body.role === "owner") throw new HttpError(403, "Only an owner can add an owner.");
      const target = await db
        .select({ role: businessMembers.role })
        .from(businessMembers)
        .innerJoin(users, eq(businessMembers.userId, users.id))
        .where(and(eq(businessMembers.businessId, companyId), sql`lower(${users.email}) = ${body.email}`));
      if (target.some((t) => t.role === "owner")) {
        throw new HttpError(403, "Only an owner can change an owner.");
      }
    }
    return addMember(companyId, body.email, body.role, session.user.id);
  });

  app.delete("/companies/:companyId/members/:userId", async (req) => {
    const { companyId, userId } = z
      .object({ companyId: z.string().uuid(), userId: z.string().uuid() })
      .parse(req.params);
    const { session, role } = await requireMember(req, companyId, MANAGERS);
    await db.transaction(async (tx) => {
      const match = and(eq(businessMembers.businessId, companyId), eq(businessMembers.userId, userId));
      const target = await tx.query.businessMembers.findFirst({ where: match });
      if (!target) throw new HttpError(404, "Member not found.");
      if (target.role === "owner" && role !== "owner") {
        throw new HttpError(403, "Only an owner can remove an owner.");
      }
      await tx.delete(businessMembers).where(match);
      await assertHasOwner(tx, companyId);
      await recordAudit(
        {
          businessId: companyId,
          actorType: "user",
          actorId: session.user.id,
          action: "member.removed",
          subjectType: "user",
          subjectId: userId,
        },
        tx,
      );
    });
    return { removed: true };
  });

  app.delete("/companies/:companyId/invites/:inviteId", async (req) => {
    const { companyId, inviteId } = z
      .object({ companyId: z.string().uuid(), inviteId: z.string().uuid() })
      .parse(req.params);
    await requireMember(req, companyId, MANAGERS);
    await db
      .delete(memberInvites)
      .where(and(eq(memberInvites.id, inviteId), eq(memberInvites.businessId, companyId)));
    return { removed: true };
  });

  app.get("/companies/:companyId/audit", async (req) => {
    const { companyId } = z.object({ companyId: z.string().uuid() }).parse(req.params);
    await requireMember(req, companyId);
    return db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.businessId, companyId))
      .orderBy(desc(auditEvents.createdAt))
      .limit(100);
  });
}
