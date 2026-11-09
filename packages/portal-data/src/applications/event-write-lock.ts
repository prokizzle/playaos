/**
 * The locks an id-keyed application write takes before it checks the application's event
 * (ADR-128/132, context/knowledge/patterns/event-row-lock-order.md).
 *
 * Order: org FOR KEY SHARE, then the application row FOR NO KEY UPDATE. The caller then reads the
 * event FOR SHARE (`assertEventWritable`) and writes. A transition locks the applicant's profile,
 * then the application row, then the event, and registration holds the profile while it waits for
 * the event FOR UPDATE. A writer that held the event SHARE first and then waited for the
 * application row closed a cycle with those two (40P01). Taking the application row before the
 * event keeps every application writer in one order. These writers set no profile foreign key, so
 * they take no profile lock; a writer that does must lock those profiles before this call.
 *
 * Self-contained on purpose: the MCP bundle inlines this module (packages/mcp/tsdown.config.ts).
 */

import type { Tx } from "@playa-os/db";
import { applications, organizations } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

/**
 * Lock the org and the application row, and return the application's `event_id` and applicant
 * (`user_id`), or `null` when the application does not exist in this org. A missing org is
 * `NotFoundError`.
 */
export async function lockApplicationForEventWrite(
  tx: Pick<Tx, "select">,
  orgId: string,
  applicationId: string,
): Promise<{ eventId: string | null; userId: string } | null> {
  const [org] = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1)
    .for("key share");
  if (!org) throw new NotFoundError("Organization", orgId);

  const [application] = await tx
    .select({ eventId: applications.eventId, userId: applications.userId })
    .from(applications)
    .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)))
    .limit(1)
    .for("no key update");
  return application ? { eventId: application.eventId ?? null, userId: application.userId } : null;
}
