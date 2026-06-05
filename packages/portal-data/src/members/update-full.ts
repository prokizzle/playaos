import type { DbSchema } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

export interface MemberFullUpdatePayload {
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  playaName?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  birthday?: string | null;
  dietaryRestrictions?: unknown;
  otherAllergies?: string | null;
  hasEpipen?: boolean;
  tshirtSize?: string | null;
  adminTitle?: string | null;
  bio?: string | null;
  referredByUserId?: string | null;
  socialMedia?: unknown;
  showSocialsInDirectory?: boolean;
  directoryNameDisplay?: string | null;
  teamInterests?: unknown;
  homeCity?: string | null;
  [key: string]: unknown;
}

export interface MemberFullUpdateCampYearFields {
  arrivalDate?: string | null;
  departureDate?: string | null;
  arrivalTime?: string | null;
  departureTime?: string | null;
  isBuildWeek?: boolean;
  buildArrivalDate?: string | null;
  isStrike?: boolean;
  transportMode?: string | null;
  burnerBusArrivalDate?: string | null;
  burnerBusArrivalTime?: string | null;
  burnerAirArrivalDate?: string | null;
  burnerAirArrivalTime?: string | null;
  burnerAirDepartureDate?: string | null;
  burnerAirDepartureTime?: string | null;
  privatePlaneArrivalDate?: string | null;
  privatePlaneArrivalTime?: string | null;
  privatePlaneDepartureDate?: string | null;
  privatePlaneDepartureTime?: string | null;
  containerService?: string | null;
  containerItemCount?: number;
  containerShippingNotes?: string | null;
  wantsBikeRental?: boolean;
  bikeTypePreference?: string | null;
  cookOrCleanPreference?: string | null;
}

export type UpdateFullResult =
  | { ok: true; value: { profileId: string } }
  | { ok: false; code: "not_found" | "internal"; error: string };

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

    if (campYearFields && Object.keys(campYearFields).length > 0) {
      const currentYear = new Date().getFullYear();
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
