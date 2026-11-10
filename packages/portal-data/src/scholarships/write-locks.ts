import type { Tx } from "@playa-os/db";
import { profiles, scholarships } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";

/**
 * The locks a scholarship insert takes before its event's SHARE lock (ADR-132,
 * context/knowledge/patterns/event-row-lock-order.md): org KEY SHARE, then the member's profile KEY
 * SHARE. The insert's foreign keys take these same locks anyway; taking them first keeps the
 * org, then profiles, then event order, so the event SHARE lock never waits behind a profile.
 */
export async function lockScholarshipWriter(tx: Pick<Tx, "select">, orgId: string, userId: string): Promise<void> {
  await lockOrgKeyShare(tx, orgId);
  const [member] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.id, userId)))
    .limit(1)
    .for("key share");
  if (!member) throw new NotFoundError("Member", userId);
}

/**
 * The event lock an existing scholarship's status change or delete takes before the scholarship row
 * (ADR-132, context/knowledge/patterns/event-row-lock-order.md). A refund takes the event FOR UPDATE
 * (the bike window trigger) and then resets the member's scholarship, so a writer that locked the
 * scholarship first and then waited for the event deadlocked with it (40P01, #2397 review).
 *
 * Reads the row's event without a lock, then holds that event FOR SHARE to commit, refusing an
 * archived one (EventReadOnlyError). Returns undefined when the scholarship is missing. The caller
 * then locks the row and must refuse it if its event no longer matches the one held here.
 */
export async function lockScholarshipEvent(
  tx: Tx,
  orgId: string,
  scholarshipId: string,
): Promise<{ eventId: string | null } | undefined> {
  const [seen] = await tx
    .select({ eventId: scholarships.eventId })
    .from(scholarships)
    .where(and(eq(scholarships.orgId, orgId), eq(scholarships.id, scholarshipId)))
    .limit(1);
  if (!seen) return undefined;
  await assertEventWritable(tx, orgId, seen.eventId);
  return seen;
}
