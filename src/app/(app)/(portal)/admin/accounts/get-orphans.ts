"use server";

import { and, eq, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

export interface OrphanProfile {
  id: string;
  email: string;
  createdAt: string | null;
  invitedAt: string | null;
}

/**
 * Returns profiles with the placeholder "New User" name that have never signed in
 * (clerkUserId IS NULL). These are created via bulk import and never claimed.
 * Note: the firstName/lastName filter is intentional — non-orphan profiles without
 * Clerk users (e.g. invited members not yet signed in) have real names and are
 * managed separately.
 * Derives orgId internally from the admin session context.
 */
export async function getOrphans(): Promise<OrphanProfile[]> {
  const { orgId } = await requireAdminContext();
  return db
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
        sql`${profiles.clerkUserId} IS NULL`,
      ),
    );
}
