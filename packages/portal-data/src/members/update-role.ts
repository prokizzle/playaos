import type { DbSchema } from "@playa-os/db/client";
import { isActiveAdminProfileStatus } from "@playa-os/db/profile-status";
import { profiles } from "@playa-os/db/schema";
import { isAdminRole } from "@playa-os/portal-data/contracts/profile-role";
import { checkPlanLimit, PlanLimitError } from "@playa-os/portal-data/gates/plan-limits";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

export type UpdateRoleResult =
  | { ok: true; value: { profileId: string; role: string } }
  | { ok: false; code: "not_found" | "plan_limit" | "internal"; error: string };

/**
 * Update a profile's role. When promoting to admin/super_admin from a non-admin
 * role where the profile's status counts against the admin cap, the admin plan
 * limit is checked before the update (mirrors the portal gate in the tRPC
 * updateRole procedure).
 */
export async function updateMemberRole(input: {
  db: Db;
  orgId: string;
  profileId: string;
  role: string;
}): Promise<UpdateRoleResult> {
  const { db, orgId, profileId, role } = input;

  try {
    const isPromotion = isAdminRole(role);

    if (isPromotion) {
      const [current] = await db
        .select({ role: profiles.role, status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .limit(1);
      if (!current) return { ok: false, code: "not_found", error: "Profile not found" };

      const wasAdmin = isAdminRole(current.role);
      if (!wasAdmin && isActiveAdminProfileStatus(current.status ?? "")) {
        await checkPlanLimit(orgId, "admins");
      }
    } else {
      const [profile] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .limit(1);
      if (!profile) return { ok: false, code: "not_found", error: "Profile not found" };
    }

    await db
      .update(profiles)
      .set({ role })
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

    return { ok: true, value: { profileId, role } };
  } catch (err) {
    if (err instanceof PlanLimitError) return { ok: false, code: "plan_limit", error: err.message };
    logError(err, { action: "members/updateRole", extra: { orgId, profileId, role } });
    return { ok: false, code: "internal", error: "Failed to update member role" };
  }
}
