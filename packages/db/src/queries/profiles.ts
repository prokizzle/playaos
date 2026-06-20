import { and, asc, desc, eq, type SQL, sql } from "drizzle-orm";

import { db, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import { profiles } from "../schema/schema";

type ProfileFilters = {
  role?: "applicant" | "member" | "admin" | "super_admin";
  status?: string;
  limit?: number;
  offset?: number;
};

/**
 * Get a profile by user ID.
 */
export async function getProfileById(id: string, orgId: string) {
  return db.query.profiles.findFirst({
    where: and(eq(profiles.id, id), eq(profiles.orgId, orgId)),
  });
}

/**
 * Get a profile by its row id (`profiles.id`, the internal UUID — not the
 * Supabase user id) — RLS-enforced (PLA-326 pilot).
 *
 * The `orgId` filter is intentionally removed from the WHERE clause —
 * Postgres RLS policies on `profiles` (see migration
 * `20260513220800_rls_policies_pilot.sql`) enforce it from the injected
 * Supabase JWT claims. A cross-org lookup returns `undefined` rather than
 * leaking the row.
 */
export async function getProfileByIdRls(id: string, ctx: { supabaseUserId: string; orgId: string }) {
  const token = buildRlsToken(ctx);
  return dbRls.rls(token, (tx) =>
    tx.query.profiles.findFirst({
      where: eq(profiles.id, id),
    }),
  );
}

/**
 * Resolve the profile row id (`profiles.id`) for a Supabase auth user within a
 * given org. Returns `null` when the user has no profile in that org (e.g. a
 * pure org owner who was never provisioned a profile row).
 *
 * Used to record `api_keys.created_by_user_id`, which FKs `profiles.id` — not
 * the Supabase auth user id.
 */
export async function getProfileIdBySupabaseUser(supabaseUserId: string, orgId: string): Promise<string | null> {
  const profile = await db.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.supabaseUserId, supabaseUserId), eq(profiles.orgId, orgId)),
  });
  return profile?.id ?? null;
}

/**
 * Get a profile by email address.
 */
export async function getProfileByEmail(email: string, orgId: string) {
  return db.query.profiles.findFirst({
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

  // Stable order (newest first, id tiebreak) so cursor (offset) pagination is deterministic.
  return db.query.profiles.findMany({
    where: and(...conditions),
    orderBy: [desc(profiles.createdAt), asc(profiles.id)],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/**
 * Count profiles grouped by role and status. Used by the MCP `playaos://members`
 * resource to render a compact summary without pulling full profile rows
 * (PII like email, phone, etc.). The aggregation runs in Postgres.
 */
export async function countProfilesByRoleAndStatus(
  orgId: string,
): Promise<Array<{ role: string | null; status: string | null; count: number }>> {
  return db
    .select({
      role: profiles.role,
      status: profiles.status,
      count: sql<number>`count(*)::int`,
    })
    .from(profiles)
    .where(eq(profiles.orgId, orgId))
    .groupBy(profiles.role, profiles.status);
}
