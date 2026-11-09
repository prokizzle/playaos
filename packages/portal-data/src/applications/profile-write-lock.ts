/**
 * The locks an id-keyed application write takes when it sets a profile foreign key on the
 * application (`assigned_interviewer_id`, `decision_made_by_user_id`, `reviewed_by_user_id`), or
 * updates the applicant's profile (ADR-128/132, context/knowledge/patterns/event-row-lock-order.md).
 *
 * Order: org FOR KEY SHARE, the referenced profiles FOR NO KEY UPDATE in id order, the application
 * row FOR NO KEY UPDATE, then the event FOR SHARE. Setting a profile foreign key takes that profile
 * FOR KEY SHARE, late. A registration holds its member's profile FOR UPDATE and then waits for the
 * event, so a writer that held the event (or the application, which a transition reaches after the
 * applicant's profile) before reaching the profile could deadlock with it (40P01).
 *
 * Only the new value of a foreign key needs a lock: moving a key away from a profile takes no lock
 * on it. A writer that clears the key passes no id.
 */

import type { Tx } from "@playa-os/db";
import { applications } from "@playa-os/db/schema";
import { ConflictError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import type { ProfileIdSet } from "../shared/profile-id-set";
import { lockShelterProfiles } from "../shelters/profile-lock";
import { lockApplicationForEventWrite } from "./event-write-lock";

/**
 * Lock the org, `profileIds` (nulls dropped) and the application, without checking its event. For a
 * write that is allowed on an archived event, such as recording an invitation that was already
 * delivered. Returns the application's `eventId` and `userId` (read under the lock, so a caller
 * that chose the profiles from an unlocked read can re-check them) and the profile ids that exist
 * in the org; the
 * caller decides what a missing one means. Throws `NotFoundError` when the application is not in
 * the org.
 */
export async function lockApplicationProfiles(
  tx: Pick<Tx, "select">,
  orgId: string,
  applicationId: string,
  profileIds: readonly (string | null | undefined)[],
): Promise<{ eventId: string | null; userId: string; profiles: ProfileIdSet }> {
  await lockOrgKeyShare(tx, orgId);
  const ids = profileIds.filter((id): id is string => typeof id === "string");
  const profiles = await lockShelterProfiles(tx, orgId, ids);
  const application = await lockApplicationForEventWrite(tx, orgId, applicationId);
  if (!application) throw new NotFoundError("Application");
  return { eventId: application.eventId, userId: application.userId, profiles };
}

/**
 * `lockApplicationProfiles`, then the event FOR SHARE. Throws `EventReadOnlyError` when the
 * application's event is archived.
 */
export async function lockApplicationProfilesForWrite(
  tx: Pick<Tx, "select">,
  orgId: string,
  applicationId: string,
  profileIds: readonly (string | null | undefined)[],
): Promise<{ eventId: string | null; userId: string; profiles: ProfileIdSet }> {
  const application = await lockApplicationProfiles(tx, orgId, applicationId, profileIds);
  await assertEventWritable(tx, orgId, application.eventId);
  return application;
}

/**
 * For a write that updates the applicant's profile: read the applicant unlocked, then lock the org,
 * the applicant's and `otherProfileIds`' profiles and the application, and re-check the applicant
 * under the lock. With `eventWritable`, also the event FOR SHARE (refuses an archived event).
 * Returns `null` when the application is not in the org; throws `ConflictError` when the applicant
 * changed between the read and the lock, since the wrong profile is then locked.
 */
export async function lockApplicationWithApplicant(
  tx: Pick<Tx, "select">,
  orgId: string,
  applicationId: string,
  otherProfileIds: readonly (string | null | undefined)[],
  options: { eventWritable: boolean },
): Promise<{ eventId: string | null; userId: string; profiles: ProfileIdSet } | null> {
  const [unlocked] = await tx
    .select({ userId: applications.userId })
    .from(applications)
    .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
  if (!unlocked) return null;
  const ids = [unlocked.userId, ...otherProfileIds];
  const locked = options.eventWritable
    ? await lockApplicationProfilesForWrite(tx, orgId, applicationId, ids)
    : await lockApplicationProfiles(tx, orgId, applicationId, ids);
  if (locked.userId !== unlocked.userId) {
    throw new ConflictError("The application changed while it was being updated. Try again.");
  }
  return locked;
}
