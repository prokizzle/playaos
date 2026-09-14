import type { DbSchema } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";

import crypto from "node:crypto";

export interface ProvisionMembershipInput {
  supabaseUserId: string;
  /** `null` for a roster member with no address on file (ADR-060). */
  email: string | null;
  firstName: string;
  lastName: string;
  role: string;
  status: string;
  orgId: string;
  phone?: string | null;
  /** When provided and role/status is member-tier, creates the camp year row atomically. */
  activeYear?: number | null;
}

/**
 * Insert a profile row and, when appropriate, a matching member_camp_years row.
 * Accepts either the root db or a transaction — callers choose the isolation level.
 *
 * Camp year is created when `activeYear` is set and the role is member/admin/super_admin
 * with an active/registered status. Applicants, invite_sent, and orgs without an active
 * year get no camp year (gates handle first-time setup).
 */
export async function provisionMembership(
  db: PgDatabase<PostgresJsQueryResultHKT, DbSchema>,
  input: ProvisionMembershipInput,
): Promise<{ profileId: string }> {
  const profileId = crypto.randomUUID();

  const [inserted] = await db
    .insert(profiles)
    .values({
      id: profileId,
      supabaseUserId: input.supabaseUserId,
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      status: input.status,
      orgId: input.orgId,
      phone: input.phone ?? null,
      referralCode: crypto.randomUUID().slice(0, 8),
    })
    .onConflictDoNothing()
    .returning({ id: profiles.id });

  // On conflict the insert is a no-op and returning() yields nothing.
  // Look up the existing row so the camp year gets the correct profile id.
  // If no row is found, the conflict was on a different constraint (e.g. a
  // referralCode collision) — throw rather than silently use a phantom id.
  let resolvedId = inserted?.id;
  if (!resolvedId) {
    const existing = await db.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.supabaseUserId, input.supabaseUserId), eq(profiles.orgId, input.orgId)),
    });
    if (!existing) {
      throw new Error(
        "provisionMembership: insert conflict but no existing profile found — possible constraint collision",
      );
    }
    resolvedId = existing.id;
  }

  if (shouldCreateMemberCampYear(input.role, input.status, input.activeYear)) {
    await db
      .insert(memberCampYears)
      .values({ userId: resolvedId, year: input.activeYear!, orgId: input.orgId })
      .onConflictDoNothing();
  }

  return { profileId: resolvedId };
}

/** Whether a camp-year row should be created alongside the profile insert. */
export function shouldCreateMemberCampYear(
  role: string,
  status: string,
  activeYear: number | null | undefined,
): boolean {
  if (activeYear == null) return false;
  return ["member", "admin", "super_admin"].includes(role) && ["active", "registered"].includes(status);
}
