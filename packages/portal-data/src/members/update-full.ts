import type { Tx } from "@playa-os/db";
import type { DbSchema } from "@playa-os/db/client";
import { campYears, memberCampYears, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { lockAnnualYearRow, lockOrgKeyShare, syncMainEventParticipation } from "./main-event-sync";
import { hasCampYearFieldUpdates, toMainEventYearPatch } from "./update-full-helpers";
import type { MemberFullUpdateCampYearFields, MemberFullUpdatePayload, UpdateFullResult } from "./update-full-types";

export type { MemberFullUpdateCampYearFields, MemberFullUpdatePayload, UpdateFullResult } from "./update-full-types";

type Db = PostgresJsDatabase<DbSchema>;

const NO_ACTIVE_YEAR: UpdateFullResult = {
  ok: false,
  code: "validation",
  error: "No active camp year is configured",
};

/**
 * Admin full-profile update (PLA-702). Updates profile fields and the configured active camp
 * year's member_camp_years row in one transaction, mirroring the main-event fields onto that
 * year's main event (playa-0i3qp.25). Profile existence is org-scoped; missing → not_found.
 * Camp-year fields with no active camp year → validation, and nothing is written.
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
    const yearFields = hasCampYearFieldUpdates(campYearFields) ? campYearFields : undefined;

    return await db.transaction(async (tx) => {
      // Resolve the year on the injected client, inside the transaction, before any write.
      const year = yearFields ? await configuredCampYear(tx, orgId) : undefined;
      if (yearFields && year === undefined) return NO_ACTIVE_YEAR;

      const [existing] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .limit(1);
      if (!existing) return { ok: false, code: "not_found", error: "Profile not found" } as const;
      // The org before the profile write when the annual row may be inserted (event-row-lock-order.md).
      if (yearFields) await lockOrgKeyShare(tx, orgId);

      await tx
        .update(profiles)
        .set(profileData as Partial<typeof profiles.$inferInsert>)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

      if (yearFields && year !== undefined) await updateCampYear(tx, orgId, profileId, year, yearFields);

      return { ok: true, value: { profileId } } as const;
    });
  } catch (err) {
    logError(err, { action: "members/updateFull", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to update member" };
  }
}

async function configuredCampYear(tx: Tx, orgId: string): Promise<number | undefined> {
  const [active] = await tx
    .select({ year: campYears.year })
    .from(campYears)
    .where(and(eq(campYears.orgId, orgId), eq(campYears.status, "active")))
    .limit(1);
  return active?.year;
}

/** Updates the year's annual row, then mirrors the main-event fields from its pre-edit state. */
async function updateCampYear(
  tx: Tx,
  orgId: string,
  profileId: string,
  year: number,
  fields: MemberFullUpdateCampYearFields,
): Promise<void> {
  const yearRow = and(
    eq(memberCampYears.userId, profileId),
    eq(memberCampYears.year, year),
    eq(memberCampYears.orgId, orgId),
  );
  const before = await lockAnnualYearRow(tx, orgId, profileId, year);
  // The annual write is update-only, so with no row it changes nothing; mirror nothing either.
  if (!before) return;

  await tx
    .update(memberCampYears)
    .set(fields as Partial<typeof memberCampYears.$inferInsert>)
    .where(yearRow);
  const eventPatch = toMainEventYearPatch(fields);
  // Annual-only fields (or a bike type the event cannot hold) leave nothing to mirror.
  if (Object.keys(eventPatch).length > 0)
    await syncMainEventParticipation(
      tx,
      orgId,
      profileId,
      year,
      eventPatch,
      before,
      fields as Partial<typeof memberCampYears.$inferInsert>,
    );
}
