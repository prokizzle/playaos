import type { DbSchema } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

export type UpdateRoleResult =
  | { ok: true; value: { profileId: string; role: string } }
  | { ok: false; code: "not_found" | "internal"; error: string };

/**
 * Update a profile's role, scoped to `orgId`. Returns `not_found` when the
 * profile is not in the org.
 */
export async function updateMemberRole(input: {
  db: Db;
  orgId: string;
  profileId: string;
  role: string;
}): Promise<UpdateRoleResult> {
  const { db, orgId, profileId, role } = input;

  try {
    const [profile] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
      .limit(1);
    if (!profile) return { ok: false, code: "not_found", error: "Profile not found" };

    await db
      .update(profiles)
      .set({ role })
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

    return { ok: true, value: { profileId, role } };
  } catch (err) {
    logError(err, { action: "members/updateRole", extra: { orgId, profileId, role } });
    return { ok: false, code: "internal", error: "Failed to update member role" };
  }
}
