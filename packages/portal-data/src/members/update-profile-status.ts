/**
 * Moves a profile to a new status: validates the status and the transition, and serializes
 * moves into an active status under the org lock. Shared by the admin server action and the REST
 * route so the two transports cannot drift (PORTAL-03).
 */

import { dbAdmin } from "@playa-os/db/client";
import { runWithOrgLock } from "@playa-os/db/org-lock";
import { isActiveProfileStatus } from "@playa-os/db/profile-status";
import { profiles } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { assertValidProfileStatus, assertValidProfileTransition, type ProfileStatus } from "../contracts";

export async function updateOrgProfileStatus(orgId: string, profileId: string, status: string): Promise<void> {
  assertValidProfileStatus(status);

  if (isActiveProfileStatus(status)) {
    // Target status is active — lock org + re-read the profile inside the
    // lock so the transition check cannot race a concurrent write.
    await runWithOrgLock(orgId, async (tx) => {
      const fresh = await tx.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { status: true },
      });
      if (!fresh) throw new NotFoundError("Profile", profileId);
      assertValidProfileTransition(fresh.status as ProfileStatus, status);
      await tx
        .update(profiles)
        .set({ status })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    });
    return;
  }

  // Target status is not active — no lock needed.
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { status: true },
  });
  if (!profile) throw new NotFoundError("Profile", profileId);
  assertValidProfileTransition(profile.status as ProfileStatus, status);
  await dbAdmin
    .update(profiles)
    .set({ status })
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
}
