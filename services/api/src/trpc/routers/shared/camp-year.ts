import { campYears, memberCampYears } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

import type { dbAdmin } from "../../../lib/db";

type CampYearFields = Partial<Omit<typeof memberCampYears.$inferInsert, "userId" | "year" | "orgId" | "updatedAt">>;

/**
 * Resolve the org's active camp year, falling back to the current calendar year
 * when no camp year is marked active. Centralized here so every profile/shift
 * camp-year read+write keys off the same year (the server clock desyncs from the
 * active camp year off-season — PLA-947).
 */
export async function getActiveCampYear(dbClient: typeof dbAdmin, orgId: string): Promise<number> {
  const active = await dbClient.query.campYears.findFirst({
    columns: { year: true },
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "active")),
  });
  return active?.year ?? new Date().getFullYear();
}

export async function upsertCampYear(
  dbClient: typeof dbAdmin,
  userId: string,
  year: number,
  orgId: string,
  fields: CampYearFields = {},
) {
  const values = { userId, year, orgId, ...fields, updatedAt: new Date().toISOString() };

  return dbClient
    .insert(memberCampYears)
    .values(values)
    .onConflictDoUpdate({
      target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId],
      set: { ...fields, updatedAt: new Date().toISOString() },
    });
}
