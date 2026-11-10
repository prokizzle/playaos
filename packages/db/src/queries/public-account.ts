import { and, eq, isNull, notInArray, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import type { DbSchema } from "../client";
import { dbAdmin } from "../client";
import { withPoolRetry } from "../pool-retry";
import { globalAccounts, organizations, profiles } from "../schema/schema";

/**
 * Resolve a Supabase `auth.users` id by email via the indexed `global_accounts`
 * mirror (PLA-842). Avoids paginated `auth.admin.listUsers` scans in webhooks
 * and imports (PLA-826).
 */
export async function getSupabaseUserIdByEmail(
  database: PostgresJsDatabase<DbSchema>,
  email: string,
): Promise<string | null> {
  const rows = await database
    .select({ id: globalAccounts.id })
    .from(globalAccounts)
    .where(eq(globalAccounts.email, email))
    .limit(2);
  // Email is not unique on global_accounts (PLA-842); refuse ambiguous matches.
  const [only] = rows;
  if (rows.length !== 1 || !only) return null;
  return only.id;
}

export interface GlobalAccount {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  status: string;
}

/** Look up a global_accounts row by Supabase user id. Returns null when missing. */
export async function getGlobalAccountById(id: string): Promise<GlobalAccount | null> {
  // Retried: this is the /mcp OAuth auth-path read (verifyMcpBearer → the
  // account status gate). Under pooler saturation Supavisor answers
  // ECHECKOUTTIMEOUT, which used to surface as an auth failure on a request
  // that would have succeeded milliseconds later (Sentry PLAYA-OS-15).
  const [row] = await withPoolRetry(() =>
    dbAdmin
      .select({
        id: globalAccounts.id,
        email: globalAccounts.email,
        firstName: globalAccounts.firstName,
        lastName: globalAccounts.lastName,
        status: globalAccounts.status,
      })
      .from(globalAccounts)
      .where(eq(globalAccounts.id, id))
      .limit(1),
  );
  return row ?? null;
}

/**
 * Read-or-create the `global_accounts` row for a signed-in gift-layer user.
 * Idempotent: the insert is a no-op when the row already exists (apps/auth may
 * also provision it on first sign-in; this guarantees the dashboard works on a
 * first visit regardless). `id` is the Supabase `auth.users` id.
 */
export async function getOrCreateGlobalAccount(input: { id: string; email: string | null }): Promise<GlobalAccount> {
  await dbAdmin
    .insert(globalAccounts)
    .values({ id: input.id, email: input.email })
    .onConflictDoNothing({ target: globalAccounts.id });

  const [row] = await dbAdmin
    .select({
      id: globalAccounts.id,
      email: globalAccounts.email,
      firstName: globalAccounts.firstName,
      lastName: globalAccounts.lastName,
      status: globalAccounts.status,
    })
    .from(globalAccounts)
    .where(eq(globalAccounts.id, input.id))
    .limit(1);

  // The row was just upserted, so it exists; fall back defensively.
  return row ?? { id: input.id, email: input.email, firstName: null, lastName: null, status: "active" };
}

export async function updateGlobalAccount(
  id: string,
  patch: { firstName?: string | null; lastName?: string | null },
): Promise<GlobalAccount> {
  const [row] = await dbAdmin.update(globalAccounts).set(patch).where(eq(globalAccounts.id, id)).returning({
    id: globalAccounts.id,
    email: globalAccounts.email,
    firstName: globalAccounts.firstName,
    lastName: globalAccounts.lastName,
    status: globalAccounts.status,
  });

  if (!row) throw new Error(`Global account ${id} not found`);
  return row;
}

export async function deactivateGlobalAccount(id: string): Promise<GlobalAccount> {
  const [row] = await dbAdmin
    .update(globalAccounts)
    .set({ status: "inactive" })
    .where(eq(globalAccounts.id, id))
    .returning({
      id: globalAccounts.id,
      email: globalAccounts.email,
      firstName: globalAccounts.firstName,
      lastName: globalAccounts.lastName,
      status: globalAccounts.status,
    });

  if (!row) throw new Error(`Global account ${id} not found`);
  return row;
}

export interface UserCamp {
  orgId: string;
  name: string;
  slug: string;
  role: string | null;
}

/** Profile statuses portal auth refuses for camp membership (PLA-1209). */
export const CAMP_MEMBERSHIP_EXCLUDED_STATUSES = ["inactive", "rejected"] as const;

/**
 * Portal-auth parity for camp membership: only `inactive` / `rejected` are refused.
 * `null` and every other status (e.g. `registered`, `active`) remain listable.
 */
export function isListableCampProfileStatus(status: string | null | undefined): boolean {
  return status !== "inactive" && status !== "rejected";
}

// A membership in any of these roles can reach the platform console.
const PLATFORM_ROLES = new Set(["admin", "super_admin"]);

/**
 * List the camps (orgs) a Supabase user belongs to, plus whether any membership
 * is platform-capable — for the dashboard's role-aware home. Mirrors the auth
 * app's post-auth-destination logic. Privileged read (`db`/`dbAdmin`); the
 * dashboard only renders the caller's own camps.
 *
 * Inactive and rejected profiles are omitted so camp MCP tools gated by
 * `withOrgAccount` (and playaos_my_camps) match portal auth, which refuses those
 * statuses (PLA-1209 review). Null status is kept (SQL `NOT IN` alone would drop it).
 */
export async function listUserCamps(supabaseUserId: string): Promise<{ camps: UserCamp[]; isPlatformAdmin: boolean }> {
  const camps = await dbAdmin
    .select({
      orgId: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      role: profiles.role,
    })
    .from(profiles)
    .innerJoin(organizations, eq(profiles.orgId, organizations.id))
    .where(
      and(
        eq(profiles.supabaseUserId, supabaseUserId),
        or(isNull(profiles.status), notInArray(profiles.status, [...CAMP_MEMBERSHIP_EXCLUDED_STATUSES])),
      ),
    )
    .orderBy(organizations.name);

  const isPlatformAdmin = camps.some((c) => c.role != null && PLATFORM_ROLES.has(c.role));
  return { camps, isPlatformAdmin };
}
