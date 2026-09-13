import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { and, eq, isNull, ne, or } from "drizzle-orm";

import type { BikeInterestRow } from "./reservations";

/**
 * Every member's bike-interest answers for one camp year, with the profile
 * fields reservation matching needs (PLA-1180).
 *
 * Excludes members who declined the camp (`attendance_response = 'not_attending'`)
 * but keeps everyone else — attending, interested, undecided, or no answer yet —
 * since RSVPs trickle in. Mirrors Waffles' `listBikeInterestForYear`.
 *
 * `orgId` scopes both the join and the WHERE, so a profile from another camp can
 * never attach to this camp's row.
 */
export async function listBikeInterestForYear(orgId: string, year: number): Promise<BikeInterestRow[]> {
  const rows = await dbAdmin
    .select({
      userId: memberCampYears.userId,
      wantsBikeRental: memberCampYears.wantsBikeRental,
      bikeTypePreference: memberCampYears.bikeTypePreference,
      arrivalDate: memberCampYears.arrivalDate,
      name: profiles.name,
      email: profiles.email,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        // `<>` alone would also drop NULL (no answer yet), which must stay in.
        or(isNull(memberCampYears.attendanceResponse), ne(memberCampYears.attendanceResponse, "not_attending")),
      ),
    );

  return rows.map((row) => ({
    userId: row.userId,
    wantsBikeRental: row.wantsBikeRental,
    bikeTypePreference: row.bikeTypePreference,
    arrivalDate: row.arrivalDate,
    profiles: { name: row.name, email: row.email },
  }));
}
