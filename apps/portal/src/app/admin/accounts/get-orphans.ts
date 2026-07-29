"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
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
 * Derives orgId internally from the admin session context.
 */
export async function getOrphans(): Promise<OrphanProfile[]> {
  const { orgId } = await requireAdminContext();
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
