import { memberCampYears } from "@playa-os/db";

import type { dbAdmin } from "../../../lib/db";

type CampYearFields = Partial<Omit<typeof memberCampYears.$inferInsert, "userId" | "year" | "orgId" | "updatedAt">>;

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
