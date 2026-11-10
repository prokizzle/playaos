"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, count, eq, inArray, or, sql } from "drizzle-orm";

/**
 * Lightweight counts for tab badge numbers.
 * Full data fetching is handled by individual tab server actions. The Duplicates badge is not
 * counted here: it is the length of the groups `detectDuplicates` already loaded, so the badge
 * and the list can never disagree (playa-0i3qp.11.77).
 * Derives orgId from the caller's session — do not pass orgId from client components.
 */
export async function getAccountCounts(): Promise<Result<{ attentionCount: number; orphanCount: number }>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const [attentionCount, orphanCount] = await Promise.all([getAttentionCount(orgId), getOrphanCount(orgId)]);
      return { attentionCount, orphanCount };
    },
    { action: "getAccountCounts" },
  );
}

/**
 * Count profiles stuck in a wrong state:
 * - registered + role=admin (locked out of dashboard)
 * - registered + role=member (imported but never onboarded)
 * - "New User" name profiles that have a supabaseUserId (have signed in but placeholder name remains)
 */
async function getAttentionCount(orgId: string): Promise<number> {
  const result = await dbAdmin
    .select({ value: count() })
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
    );

  return result[0]?.value ?? 0;
}

/**
 * Count orphan profiles: placeholder "New User" name, never signed in (no supabaseUserId).
 */
async function getOrphanCount(orgId: string): Promise<number> {
  const result = await dbAdmin
    .select({ value: count() })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        sql`lower(${profiles.firstName}) = 'new'`,
        sql`lower(${profiles.lastName}) = 'user'`,
        sql`${profiles.supabaseUserId} IS NULL`,
      ),
    );

  return result[0]?.value ?? 0;
}
