import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { and, eq, type SQL } from "drizzle-orm";

type ProfileFilters = {
  role?: "applicant" | "member" | "admin";
  status?: string;
};

/**
 * Get a profile by user ID.
 */
export async function getProfileById(id: string, orgId: string) {
  return dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, id), eq(profiles.orgId, orgId)),
  });
}

/**
 * Get a profile by email address.
 */
export async function getProfileByEmail(email: string, orgId: string) {
  return dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
  });
}

/**
 * List profiles with optional filters.
 *
 * Note: "is attending this year" is determined by row existence in member_camp_years,
 * not a column on profiles. Use member_camp_years queries for attending filters.
 */
export async function listProfiles(orgId: string, filters: ProfileFilters = {}) {
  const conditions: SQL[] = [eq(profiles.orgId, orgId)];

  if (filters.role) {
    conditions.push(eq(profiles.role, filters.role));
  }
  if (filters.status) {
    conditions.push(eq(profiles.status, filters.status));
  }

  return dbAdmin.query.profiles.findMany({
    where: and(...conditions),
  });
}
