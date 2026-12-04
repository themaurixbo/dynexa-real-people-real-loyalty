import { PrivyClient } from "@privy-io/server-auth";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { db, schema } from "../db/client.js";
import { recordAudit } from "./audit.js";
import { env } from "./env.js";
import { HttpError } from "./errors.js";

/**
 * Identity comes from a Privy access token, verified here, and from what Privy
 * itself reports as linked to that account. Nothing in a request body or query
 * string says who the caller is.
 */

const { users, wallets, businesses, businessMembers, memberInvites } = schema;

export type Role = (typeof schema.memberRole.enumValues)[number];

export interface Session {
  user: typeof users.$inferSelect;
  emails: string[];
  /** Lower-cased addresses Privy reports as linked to this account. */
  wallets: string[];
  isPlatformAdmin: boolean;
}

interface Profile {
  emails: string[];
  phones: string[];
  wallets: string[];
}

const PROFILE_TTL_MS = 60_000;
const profiles = new Map<string, { profile: Profile; userId: string; at: number }>();
const loading = new Map<string, Promise<{ profile: Profile; userId: string; at: number }>>();

let client: PrivyClient | null = null;
function privy() {
  if (!env.privyAppId || !env.privyAppSecret) throw new HttpError(503, "Sign-in is not configured.");
  client ??= new PrivyClient(env.privyAppId, env.privyAppSecret, { apiURL: env.privyApiUrl });
  return client;
}

async function verifiedSubject(req: FastifyRequest): Promise<string> {
  const header = req.headers.authorization ?? "";
  if (!header.startsWith("Bearer ")) throw new HttpError(401, "Sign in first.");
  const auth = privy();
  try {
    const claims = await auth.verifyAuthToken(header.slice(7), env.privyVerificationKey || undefined);
    return claims.userId;
  } catch {
    throw new HttpError(401, "Your session is not valid. Sign in again.");
  }
}

async function fetchProfile(did: string): Promise<Profile> {
  const account = await privy().getUserById(did);
  const profile: Profile = { emails: [], phones: [], wallets: [] };
  for (const a of account.linkedAccounts) {
    if (a.type === "email") profile.emails.push(a.address.toLowerCase());
    if (a.type === "google_oauth") profile.emails.push(a.email.toLowerCase());
    if (a.type === "phone") profile.phones.push(a.number);
    if (a.type === "wallet" && a.chainType === "ethereum") profile.wallets.push(a.address);
  }
  profile.emails = [...new Set(profile.emails)];
  return profile;
}

/** Binds the verified account to a user row, its wallets and any pending invitations. */
async function syncUser(did: string, profile: Profile): Promise<string> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${did}))`);
    let user = await tx.query.users.findFirst({ where: eq(users.authId, did) });

    // Adopt the account this person already had under their verified contact.
    for (const contact of user ? [] : [...profile.emails, ...profile.phones, did]) {
      const [legacy] = await tx
        .update(users)
        .set({ authId: did })
        .where(and(sql`lower(${users.privyUserId}) = ${contact.toLowerCase()}`, isNull(users.authId)))
        .returning();
      if (legacy) {
        user = legacy;
        break;
      }
    }

    if (!user) {
      const contact = profile.emails[0] ?? profile.phones[0] ?? did;
      const taken = await tx.query.users.findFirst({ where: eq(users.privyUserId, contact) });
      [user] = await tx
        .insert(users)
        .values({ privyUserId: taken ? did : contact, authId: did })
        .returning();
    }
    await tx.update(users).set({ email: profile.emails[0] ?? null }).where(eq(users.id, user.id));

    const linked = profile.wallets.map((w) => w.toLowerCase());
    for (const address of profile.wallets) {
      const rows = await tx
        .select()
        .from(wallets)
        .where(and(sql`lower(${wallets.address}) = ${address.toLowerCase()}`, eq(wallets.ownerType, "user")));
      if (!rows.length) {
        await tx.insert(wallets).values({
          ownerType: "user",
          ownerId: user.id,
          address,
          chainId: 5042002,
          provider: "privy",
          verifiedAt: new Date(),
        });
      }
      for (const row of rows) {
        if (row.ownerId === user.id && row.verifiedAt) continue;
        await tx
          .update(wallets)
          .set({ ownerId: user.id, provider: "privy", verifiedAt: new Date() })
          .where(eq(wallets.id, row.id));
        if (row.ownerId !== user.id) {
          await recordAudit(
            {
              actorType: "system",
              action: "wallet.reassigned",
              subjectType: "wallet",
              subjectId: row.id,
              data: { from: row.ownerId, to: user.id },
            },
            tx,
          );
        }
      }
    }
    // Anything registered for this user that Privy does not vouch for loses its standing.
    await tx
      .update(wallets)
      .set({ verifiedAt: null })
      .where(
        and(
          eq(wallets.ownerType, "user"),
          eq(wallets.ownerId, user.id),
          linked.length ? notInArray(sql`lower(${wallets.address})`, linked) : undefined,
        ),
      );

    if (profile.emails.length) {
      const invites = await tx
        .delete(memberInvites)
        .where(inArray(sql`lower(${memberInvites.email})`, profile.emails))
        .returning();
      for (const invite of invites) {
        await tx
          .insert(businessMembers)
          .values({ businessId: invite.businessId, userId: user.id, role: invite.role })
          .onConflictDoNothing();
      }
    }
    return user.id;
  });
}

async function load(did: string, maxAgeMs: number) {
  const cached = profiles.get(did);
  if (cached && Date.now() - cached.at < maxAgeMs) return cached;
  let pending = loading.get(did);
  if (!pending) {
    pending = (async () => {
      const profile = await fetchProfile(did);
      const entry = { profile, userId: await syncUser(did, profile), at: Date.now() };
      profiles.set(did, entry);
      return entry;
    })().finally(() => loading.delete(did));
    loading.set(did, pending);
  }
  return pending;
}

async function sessionFor(did: string, maxAgeMs: number): Promise<Session> {
  const { profile, userId } = await load(did, maxAgeMs);
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) {
    profiles.delete(did);
    throw new HttpError(401, "Sign in again.");
  }
  return {
    user,
    emails: profile.emails,
    wallets: profile.wallets.map((w) => w.toLowerCase()),
    isPlatformAdmin: profile.emails.some((e) => env.platformAdmins.includes(e)),
  };
}

export async function requireUser(req: FastifyRequest): Promise<Session> {
  return sessionFor(await verifiedSubject(req), PROFILE_TTL_MS);
}

/** The caller, who must also own `address`. Re-asks Privy once for a just-created wallet. */
export async function requireWallet(req: FastifyRequest, address: string): Promise<Session> {
  const did = await verifiedSubject(req);
  let session = await sessionFor(did, PROFILE_TTL_MS);
  if (!session.wallets.includes(address.toLowerCase())) session = await sessionFor(did, 3_000);
  if (!session.wallets.includes(address.toLowerCase())) {
    throw new HttpError(403, "That wallet is not linked to your account.");
  }
  return session;
}

export async function requirePlatformAdmin(req: FastifyRequest): Promise<Session> {
  const session = await requireUser(req);
  if (!session.isPlatformAdmin) throw new HttpError(403, "Only a DYNEXA administrator can do that.");
  return session;
}

export const ANY_ROLE: readonly Role[] = ["owner", "admin", "operator", "approver"];
export const MANAGERS: readonly Role[] = ["owner", "admin"];
export const APPROVERS: readonly Role[] = ["owner", "admin", "approver"];
export const PREPARERS: readonly Role[] = ["owner", "admin", "operator"];

/**
 * The caller as a member of one company. Outsiders get the same 404 as a
 * company that does not exist.
 */
export async function requireMember(
  req: FastifyRequest,
  businessId: string,
  roles: readonly Role[] = ANY_ROLE,
) {
  const session = await requireUser(req);
  const [row] = await db
    .select({ business: businesses, role: businessMembers.role })
    .from(businessMembers)
    .innerJoin(businesses, eq(businessMembers.businessId, businesses.id))
    .where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.userId, session.user.id)));
  if (!row) throw new HttpError(404, "Company not found.");
  if (!roles.includes(row.role)) throw new HttpError(403, "Your role in this company does not allow that.");
  return { session, business: row.business, role: row.role };
}

/** Spending platform funds or issuing DYNEXA needs a company DYNEXA has verified. */
export function assertVerified(business: typeof businesses.$inferSelect) {
  if (!business.verifiedAt) {
    throw new HttpError(403, "This company is waiting for DYNEXA verification.");
  }
}
