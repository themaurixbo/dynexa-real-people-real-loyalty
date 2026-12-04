import { db, schema } from "../db/client.js";

/** Append-only: the database refuses updates and deletes on this table. */
export async function recordAudit(
  entry: {
    businessId?: string;
    actorType: string;
    actorId?: string;
    action: string;
    subjectType?: string;
    subjectId?: string;
    data?: unknown;
  },
  tx: Pick<typeof db, "insert"> = db,
) {
  await tx.insert(schema.auditEvents).values(entry);
}
