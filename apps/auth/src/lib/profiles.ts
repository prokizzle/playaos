import { dbAdmin, profiles } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

export type ProfileRole = "applicant" | "member" | "admin" | "super_admin";

/**
 * Look up a profile's role within a specific org. Returns "member" as a safe
 * default if the profile is missing or the role isn't a recognized value —
 * the verifier downstream still enforces aud-binding, so the caller never
 * trusts an unauthenticated role.
 */
export async function getProfileRole(profileId: string, orgId: string): Promise<ProfileRole> {
  const row = await dbAdmin.query.profiles.findFirst({
    columns: { role: true },
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
  });
  const role = row?.role;
  if (role === "applicant" || role === "member" || role === "admin" || role === "super_admin") {
    return role;
  }
  return "member";
}
