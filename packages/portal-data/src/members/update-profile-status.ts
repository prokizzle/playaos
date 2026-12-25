/**
 * Moves a profile to a new status: validates the status and the transition, and enforces the
 * plan's member and admin caps under the org lock. Shared by the admin server action and the REST
 * route so the two transports cannot drift (PORTAL-03).
 */

import { dbAdmin } from "@playa-os/db/client";
import { runWithOrgLock } from "@playa-os/db/org-lock";
import { isActiveAdminProfileStatus, isActiveProfileStatus } from "@playa-os/db/profile-status";
import { profiles } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { assertValidProfileStatus, assertValidProfileTransition, isAdminRole, type ProfileStatus } from "../contracts";
import { checkPlanLimit } from "../gates/plan-limits";

export async function updateOrgProfileStatus(orgId: string, profileId: string, status: string): Promise<void> {
  assertValidProfileStatus(status);

  if (isActiveProfileStatus(status)) {
    // Target status consumes the member cap — lock org + re-read the
    // profile inside the lock to prevent TOCTOU on the wasCount check.
    await runWithOrgLock(orgId, async (tx) => {
      const fresh = await tx.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { status: true, role: true },
      });
      if (!fresh) throw new NotFoundError("Profile", profileId);
      assertValidProfileTransition(fresh.status as ProfileStatus, status);
      // Gate only on transitions where the count goes UP — skip if the
      // source status already counts (approved → active stays flat).
      if (!isActiveProfileStatus(fresh.status ?? "")) {
        await checkPlanLimit(orgId, "members", tx);
      }
      // Also gate admin cap when an admin-role profile enters a counted
      // status — mirrors countUsage("admins") which filters by both role
      // and status so only this path can bypass it.
      if (isAdminRole(fresh.role) && !isActiveAdminProfileStatus(fresh.status ?? "")) {
        await checkPlanLimit(orgId, "admins", tx);
      }
      await tx
        .update(profiles)
        .set({ status })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    });
    return;
  }

  // Target status doesn't consume the cap — no lock needed.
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
