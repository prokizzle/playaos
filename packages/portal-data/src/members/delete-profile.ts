/**
 * The admin member delete's database work (portal `deleteProfile`), in one transaction.
 *
 * Lock order (context/knowledge/patterns/event-row-lock-order.md):
 * 1. the profile and every profile it referred, in id order (`lockProfilesForDelete`);
 * 2. the profile's applications, then its shift signups, then the profile.
 *
 * The profile comes before its applications because an application transition locks the applicant's
 * profile and then the application; deleting the applications first could deadlock with it (40P01).
 * The referees are locked with it because the profile delete sets their `referred_by_user_id` to
 * NULL, and a transition can hold a referee while it waits for this profile.
 *
 * A profile that is not in the org deletes nothing, as before.
 */

import type { DbSchema } from "@playa-os/db/client";
import { applications, profiles, shiftSignups } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { lockProfilesForDelete } from "./profile-delete-lock";

export async function deleteOrgProfile(
  db: PostgresJsDatabase<DbSchema>,
  orgId: string,
  profileId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockProfilesForDelete(tx, orgId, [profileId]);
    await tx.delete(applications).where(and(eq(applications.userId, profileId), eq(applications.orgId, orgId)));
    await tx.delete(shiftSignups).where(and(eq(shiftSignups.userId, profileId), eq(shiftSignups.orgId, orgId)));
    await tx.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
  });
}
