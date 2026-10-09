import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { and, eq, sql } from "drizzle-orm";

export interface OrphanProfile {
  id: string;
  email: string | null;
  createdAt: string | null;
  invitedAt: string | null;
}

/**
 * Returns profiles with the placeholder "New User" name that have no linked auth
 * account (supabaseUserId IS NULL). These are created via bulk import and never claimed.
 * Note: the firstName/lastName filter is intentional — non-orphan profiles without
 * linked auth accounts can still be valid invited members with real names.
 * The authenticated API boundary provides the organization.
 */
export async function getOrphans(orgId: string): Promise<OrphanProfile[]> {
  return dbAdmin
    .select({
      id: profiles.id,
      email: profiles.email,
      createdAt: profiles.createdAt,
      invitedAt: profiles.invitedAt,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        sql`lower(${profiles.firstName}) = 'new'`,
        sql`lower(${profiles.lastName}) = 'user'`,
        sql`${profiles.supabaseUserId} IS NULL`,
      ),
    );
}
