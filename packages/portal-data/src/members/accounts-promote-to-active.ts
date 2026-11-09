import { dbAdmin } from "@playa-os/db/client";
import { applications, memberCampYears, profiles } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";

import { resolveApplicationScope } from "../applications/application-scope";
import { assertEventsWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { lockShelterProfiles } from "../shelters/profile-lock";

/**
 * Promotes one or more stuck profiles to active membership:
 * - Sets status → "active"
 * - Upgrades role from "applicant" → "member" (leaves member/admin/super_admin untouched)
 * - Upserts a member_camp_years row for the active year (no-op if already exists)
 * - Approves each profile's active-year application, keeping its event (ADR-132); a profile with
 *   none gets one in the year's event, or on the annual path when the year has no event
 * - Refuses the whole batch with `EventReadOnlyError` when any of those events is archived
 *
 * All DB writes are wrapped in a transaction to ensure atomicity.
 */
export async function promoteToActive(orgId: string, profileIds: string[]): Promise<{ promoted: number }> {
  // Deduplicate to avoid false validation failures (inArray returns unique rows)
  const uniqueIds = [...new Set(profileIds)];
  if (uniqueIds.length === 0) return { promoted: 0 };

  // Validate all profile IDs belong to this org before writing anything
  const existingProfiles = await dbAdmin
    .select({ id: profiles.id, status: profiles.status })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, uniqueIds)));

  if (existingProfiles.length !== uniqueIds.length) {
    throw new ValidationError("One or more profiles not found in this organization.");
  }

  // Eligibility guard: refuse to re-promote profiles that are already active
  const alreadyActive = existingProfiles.filter((p) => p.status === "active");
  if (alreadyActive.length > 0) {
    throw new ValidationError("One or more profiles are already active and cannot be re-promoted.");
  }

  const scope = await resolveApplicationScope(orgId);
  if (scope.status === "no_active_year" || scope.status === "event_not_found") {
    throw new ValidationError("Configure an active camp year before promoting profiles");
  }

  const promoted = await dbAdmin.transaction(async (tx) => {
    // Lock order (context/knowledge/patterns/event-row-lock-order.md): org, the profiles in id
    // order, their applications, then their events FOR SHARE. Taking the applications first deadlocked with a transition,
    // which holds the applicant's profile and then reaches the application (40P01).
    await lockOrgKeyShare(tx, orgId);
    await lockShelterProfiles(tx, orgId, uniqueIds);
    // Approve the active-year application before changing profile status: the
    // database's application/profile sync trigger validates this ordering.
    await approveActiveYearApplications(tx, orgId, uniqueIds, scope);
    // Atomic guard: ne(status, "active") in the WHERE clause prevents re-promoting a profile
    // that became active between the pre-check above and this UPDATE (TOCTOU race).
    const updatedProfiles = await tx
      .update(profiles)
      .set({
        status: "active",
        // Only upgrade role if currently applicant — leave member/admin/super_admin untouched
        role: sql`CASE WHEN ${profiles.role} = 'applicant' THEN 'member' ELSE ${profiles.role} END`,
      })
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, uniqueIds), ne(profiles.status, "active")))
      .returning({ id: profiles.id });

    if (updatedProfiles.length !== uniqueIds.length) {
      throw new ValidationError("One or more profiles are already active and cannot be re-promoted.");
    }

    // Upsert member_camp_years for the active year
    await tx
      .insert(memberCampYears)
      .values(uniqueIds.map((userId) => ({ userId, year: scope.year, orgId })))
      .onConflictDoNothing({ target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId] });

    return updatedProfiles.length;
  });

  return { promoted };
}

type PromoteTx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];
type PromoteScope = Exclude<
  Awaited<ReturnType<typeof resolveApplicationScope>>,
  { status: "no_active_year" | "event_not_found" }
>;

/**
 * An existing application keeps its own event_id: it is approved in place. Only a profile with no
 * application this year gets a new one, in the year's resolved scope. An ambiguous year cannot
 * pick an event for it, and a profile with applications to several events is ambiguous too.
 *
 * Every event the batch writes into (the existing applications' events, and the year's event for a
 * new one) is read FOR SHARE in one statement, after the application locks. One archived event
 * refuses the whole batch before any write (ADR-132), so an archive in flight waits for it or wins.
 */
async function approveActiveYearApplications(tx: PromoteTx, orgId: string, userIds: string[], scope: PromoteScope) {
  const existing = await tx
    .select({ id: applications.id, userId: applications.userId, eventId: applications.eventId })
    .from(applications)
    .where(and(eq(applications.orgId, orgId), eq(applications.year, scope.year), inArray(applications.userId, userIds)))
    .for("update");

  const countByUser = new Map<string, number>();
  for (const row of existing) countByUser.set(row.userId, (countByUser.get(row.userId) ?? 0) + 1);
  if ([...countByUser.values()].some((count) => count > 1)) {
    throw new ValidationError("A profile has applications to several events this year; approve it in its event");
  }

  const missing = userIds.filter((userId) => !countByUser.has(userId));
  if (missing.length > 0 && scope.status === "event_required") {
    throw new ValidationError(
      "This camp has several events this year; approve each profile's application in its event",
    );
  }
  const newEventId = missing.length > 0 && scope.status === "resolved" ? scope.eventId : null;
  await assertEventsWritable(tx, orgId, [...existing.map((row) => row.eventId), newEventId]);

  if (existing.length > 0) {
    await tx
      .update(applications)
      .set({ status: "approved" })
      .where(
        and(
          eq(applications.orgId, orgId),
          inArray(
            applications.id,
            existing.map((row) => row.id),
          ),
        ),
      );
  }

  if (missing.length === 0 || scope.status === "event_required") return;

  const rows = missing.map((userId) => ({
    userId,
    year: scope.year,
    eventId: scope.eventId,
    orgId,
    status: "approved",
  }));
  await tx
    .insert(applications)
    .values(rows)
    .onConflictDoUpdate(
      scope.eventId
        ? {
            target: [applications.orgId, applications.eventId, applications.userId],
            targetWhere: isNotNull(applications.eventId),
            set: { status: "approved" },
          }
        : {
            target: [applications.userId, applications.year],
            targetWhere: isNull(applications.eventId),
            set: { status: "approved" },
            setWhere: eq(applications.orgId, orgId),
          },
    );
}
