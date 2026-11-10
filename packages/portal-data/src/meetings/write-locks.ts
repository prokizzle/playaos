import type { Tx } from "@playa-os/db";
import { profiles } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { lockOrgKeyShare } from "../participation/org-lock";

/**
 * The first two locks of a meeting insert (create, RSVP): the org and the acting profile FOR KEY
 * SHARE, the rows the insert's foreign keys reference. Taken before the event SHARE, as
 * event-row-lock-order.md requires ("profiles before event"): a registration holding the profile
 * FOR UPDATE and waiting for the event would otherwise deadlock with a writer that took the event
 * first and then reached the profile through its foreign key (playa-0i3qp.11.2.57).
 */
export async function lockMeetingWriter(tx: Pick<Tx, "select">, orgId: string, profileId: string): Promise<void> {
  await lockOrgKeyShare(tx, orgId);
  const [profile] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)))
    .limit(1)
    .for("key share");
  if (!profile) throw new NotFoundError("Profile", profileId);
}
