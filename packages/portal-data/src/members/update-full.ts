import type { DbSchema } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { getCurrentCampYear, hasCampYearFieldUpdates } from "./update-full-helpers";
import type { MemberFullUpdateCampYearFields, MemberFullUpdatePayload, UpdateFullResult } from "./update-full-types";

export type { MemberFullUpdateCampYearFields, MemberFullUpdatePayload, UpdateFullResult } from "./update-full-types";

type Db = PostgresJsDatabase<DbSchema>;

/**
 * Admin full-profile update (PLA-702). Updates profile fields and year-scoped
 * member_camp_years in a single operation. Profile existence is org-scoped;
 * missing → not_found.
 */
export async function updateMemberFull(input: {
  db: Db;
  orgId: string;
  profileId: string;
  profileData: MemberFullUpdatePayload;
  campYearFields?: MemberFullUpdateCampYearFields;
}): Promise<UpdateFullResult> {
  const { db, orgId, profileId, profileData, campYearFields } = input;

  try {
    const [existing] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
      .limit(1);
    if (!existing) return { ok: false, code: "not_found", error: "Profile not found" };

    await db
      .update(profiles)
      .set(profileData as Partial<typeof profiles.$inferInsert>)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

    if (hasCampYearFieldUpdates(campYearFields)) {
      const currentYear = getCurrentCampYear();
      await db
        .update(memberCampYears)
        .set(campYearFields as Partial<typeof memberCampYears.$inferInsert>)
        .where(
          and(
            eq(memberCampYears.userId, profileId),
            eq(memberCampYears.year, currentYear),
            eq(memberCampYears.orgId, orgId),
          ),
        );
    }

    return { ok: true, value: { profileId } };
  } catch (err) {
    logError(err, { action: "members/updateFull", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to update member" };
  }
}
