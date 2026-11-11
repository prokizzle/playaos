import type { Tx } from "@playa-os/db";
import { organizations } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { eq } from "drizzle-orm";

/**
 * The org row FOR KEY SHARE, the first lock of every participation writer
 * (context/knowledge/patterns/event-row-lock-order.md, playa-0i3qp.11.2.33).
 *
 * Annual and participation inserts take this lock anyway, through their org_id foreign keys, but
 * late: after the profile and the event. Organizer decisions and admin member edits hold the org
 * FOR UPDATE and then wait for the event or the member's profile, so a writer that reaches the
 * org last closes a cycle (40P01). Taken first, the writer waits for them before it holds
 * anything. KEY SHARE does not conflict with itself, so writers do not serialize on it, and a
 * caller that already holds the org (FOR UPDATE or KEY SHARE) re-takes it as a no-op.
 */
export async function lockOrgKeyShare(tx: Pick<Tx, "select">, orgId: string): Promise<void> {
  const [org] = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1)
    .for("key share");
  if (!org) throw new NotFoundError("Organization", orgId);
}

/**
 * The org row FOR SHARE. Use it only when a writer must serialize against the canonical-event
 * backfill (playa-0i3qp.11.39). The backfill holds every org FOR NO KEY UPDATE, which conflicts
 * with FOR SHARE but not with the FOR KEY SHARE that foreign-key checks take. So this writer waits
 * for the backfill, and profile inserts do not. FOR SHARE does not conflict with itself. It does
 * make an UPDATE of the org row (settings) wait for the writer to commit.
 */
export async function lockOrgShare(tx: Pick<Tx, "select">, orgId: string): Promise<void> {
  const [org] = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1)
    .for("share");
  if (!org) throw new NotFoundError("Organization", orgId);
}

/**
 * The org row FOR NO KEY UPDATE, the first lock of every writer that decides which event owns a
 * year's important dates (playa-0i3qp.11.81): createOrgEvent, updateOrgEvent with a start date,
 * an annual insertImportantDate, and rollover_year_into_event (20261110250000). Each reads the year's events
 * and then writes dates on that reading, so two of them running together each miss the other's
 * uncommitted row and leave the year's dates unlinked. This lock serializes them per org.
 *
 * It does not conflict with FOR KEY SHARE, so `lockOrgKeyShare` writers and org_id foreign-key
 * checks do not wait on it. It conflicts with FOR SHARE (`lockOrgShare`), FOR UPDATE and UPDATE
 * of the org row (settings), and the canonical-event backfill, which all take the org before any
 * event or date lock, so queueing here closes no cycle.
 */
export async function lockOrgYearOwnership(tx: Pick<Tx, "select">, orgId: string): Promise<void> {
  const [org] = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1)
    .for("no key update");
  if (!org) throw new NotFoundError("Organization", orgId);
}
