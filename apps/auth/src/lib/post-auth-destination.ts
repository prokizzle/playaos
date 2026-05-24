import { dbAdmin, organizations, profiles } from "@playa-os/db";
import { asc, eq } from "drizzle-orm";

export interface CampMembershipDestination {
  orgId: string;
  name: string;
  slug: string;
}

export type DirectLoginDestination =
  | { type: "platform" }
  | { type: "camp"; camp: CampMembershipDestination }
  | { type: "chooser"; camps: CampMembershipDestination[] };

function isPlatformCapableRole(role: string | null): boolean {
  return role === "admin" || role === "super_admin";
}

export async function listSupabaseUserCampMemberships(
  supabaseUserId: string,
): Promise<Array<CampMembershipDestination & { role: string | null }>> {
  return dbAdmin
    .select({
      orgId: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      role: profiles.role,
    })
    .from(profiles)
    .innerJoin(organizations, eq(profiles.orgId, organizations.id))
    .where(eq(profiles.supabaseUserId, supabaseUserId))
    .orderBy(asc(organizations.name));
}

export async function resolveDirectLoginDestination(supabaseUserId: string): Promise<DirectLoginDestination> {
  const memberships = await listSupabaseUserCampMemberships(supabaseUserId);
  if (memberships.some((membership) => isPlatformCapableRole(membership.role))) {
    return { type: "platform" };
  }

  const camps = memberships.map(({ orgId, name, slug }) => ({ orgId, name, slug }));
  if (camps.length === 1) {
    return { type: "camp", camp: camps[0] };
  }
  return { type: "chooser", camps };
}
