"use server";

import { dbAdmin } from "@playa-os/db/client";
import { applications, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { and, eq, inArray, or, sql } from "drizzle-orm";

export type AttentionCategory = "registered-admin" | "registered-member" | "new-user-signed-in";

export interface AttentionProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  status: string | null;
  role: string | null;
  supabaseUserId: string | null;
  createdAt: string | null;
  category: AttentionCategory;
  applicationCount: number;
}

/**
 * Returns profiles stuck in problematic states:
 * - registered + role=admin or member (imported but never onboarded)
 * - "New User" placeholder name with a supabaseUserId (signed in but never finished onboarding)
 */
export async function getNeedsAttention(): Promise<AttentionProfile[]> {
  const { orgId } = await requireAdminContext();

  const [profileRows, appCounts] = await Promise.all([
    dbAdmin
      .select({
        id: profiles.id,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        email: profiles.email,
        status: profiles.status,
        role: profiles.role,
        supabaseUserId: profiles.supabaseUserId,
        createdAt: profiles.createdAt,
      })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          or(
            and(eq(profiles.status, "registered"), inArray(profiles.role, ["admin", "member"])),
            and(
              sql`lower(${profiles.firstName}) = 'new'`,
              sql`lower(${profiles.lastName}) = 'user'`,
              sql`${profiles.supabaseUserId} IS NOT NULL`,
            ),
          ),
        ),
      ),
    dbAdmin
      .select({
        userId: applications.userId,
        count: sql<number>`count(*)::int`,
      })
      .from(applications)
      .where(eq(applications.orgId, orgId))
      .groupBy(applications.userId),
  ]);

  const countsByProfile = new Map(appCounts.map((r) => [r.userId, r.count]));

  return profileRows.map((p) => ({
    ...p,
    applicationCount: countsByProfile.get(p.id) ?? 0,
    category: categorize(p),
  }));
}

function categorize(p: {
  status: string | null;
  role: string | null;
  firstName: string;
  lastName: string;
  supabaseUserId: string | null;
}): AttentionCategory {
  const isNewUser = p.firstName.toLowerCase() === "new" && p.lastName.toLowerCase() === "user";
  if (isNewUser && p.supabaseUserId) return "new-user-signed-in";
  if (p.role === "admin") return "registered-admin";
  return "registered-member";
}
