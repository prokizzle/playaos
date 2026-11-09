import { dbAdmin } from "@playa-os/db/client";
import { applications, profiles } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, asc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";

import { writeConfirmedParticipation } from "../applications/approval-participation";
import { MAX_EVENT_SCOPE_YEAR, MIN_EVENT_SCOPE_YEAR } from "../org/event-scope-fields";
import { assertEventsWritable } from "../org/event-writable";
import { assertEventSeats, seatEventOf } from "../participation/event-seats";
import { lockOrgKeyShare } from "../participation/org-lock";

/**
 * The scope the caller resolved for the promotion (ADR-132): an event and its year, or a year with
 * no event (the annual path). The caller resolves it from the request (`resolveRenderedEventScope`,
 * `getRequestEventScope`); this module never reads the active camp year or the clock.
 */
export type PromoteScope = { eventId: string; year: number } | { eventId?: null; year: number };

/**
 * Promotes one or more stuck profiles to active membership:
 * - Sets status → "active"
 * - Upgrades role from "applicant" → "member" (leaves member/admin/super_admin untouched)
 * - Approves each profile's application in the scope's year, keeping its event (ADR-132); a profile
 *   with none gets one in the scope's event, or on the annual path
 * - Writes each profile's participation through the shared writer in that application's scope: a
 *   confirmed event participation, or the annual row (playa-0i3qp.11.5.3)
 * - Refuses the whole batch with `EventReadOnlyError` when any of those events is archived
 *
 * All DB writes are wrapped in a transaction to ensure atomicity.
 */
export async function promoteToActive(
  orgId: string,
  profileIds: string[],
  scope: PromoteScope | undefined,
): Promise<{ promoted: number }> {
  if (
    !scope ||
    !Number.isInteger(scope.year) ||
    scope.year < MIN_EVENT_SCOPE_YEAR ||
    scope.year > MAX_EVENT_SCOPE_YEAR
  ) {
    throw new ValidationError("Choose the event or camp year to promote these profiles into");
  }
  // Lowercase first: Postgres returns uuids lowercase, so a caller's uppercase id would miss every
  // map keyed by a returned row (applications, seats) and dedupe apart from its lowercase twin.
  // Deduplicate to avoid false validation failures (inArray returns unique rows).
  const uniqueIds = [...new Set(profileIds.map((id) => id.toLowerCase()))];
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

  const promoted = await dbAdmin.transaction(async (tx) => {
    // Lock order (context/knowledge/patterns/event-row-lock-order.md): org, the profiles in id
    // order, their applications, then their events FOR UPDATE. Taking the applications first deadlocked with a transition,
    // which holds the applicant's profile and then reaches the application (40P01).
    await lockOrgKeyShare(tx, orgId);
    // FOR UPDATE, not NO KEY UPDATE: the loop below has the writer take each profile FOR UPDATE, after
    // an earlier member's seat release has locked shifts. A signup holding a later member's profile
    // FOR KEY SHARE while it waits on such a shift would then wait on us as we wait on it (40P01).
    // Taken here for every profile, those re-locks are no-ops.
    await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, uniqueIds)))
      .orderBy(asc(profiles.id))
      .for("update");
    // Approve the active-year application before changing profile status: the
    // database's application/profile sync trigger validates this ordering.
    const eventByProfile = await approveScopeApplications(tx, orgId, uniqueIds, scope);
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

    // Each participation in its application's scope, in profile id order. The writer re-takes each
    // profile FOR UPDATE, then its member year, annual row, event and participation. The member-year
    // lock comes after the event lock above, but cannot close a cycle: every writer that takes a
    // member's year lock takes that member's profile first, and this transaction holds them all
    // (context/knowledge/patterns/event-row-lock-order.md).
    // Each one is approved like an application: created confirmed, or pending moved to confirmed, with
    // the seat release after that (writeConfirmedParticipation). Capacity was checked above.
    for (const profileId of [...uniqueIds].sort()) {
      const eventId = eventByProfile.get(profileId) ?? null;
      await writeConfirmedParticipation(
        tx,
        { orgId, profileId, scope: eventId ? { eventId } : { year: scope.year } },
        {},
      );
    }

    return updatedProfiles.length;
  });

  return { promoted };
}

type PromoteTx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/** Refuse the batch when any event would get more confirmed seats than its capacity. */
async function assertBatchSeats(
  tx: PromoteTx,
  orgId: string,
  eventByProfile: ReadonlyMap<string, string | null>,
  annualSeatEvent: string | null,
): Promise<void> {
  const profilesByEvent = new Map<string, string[]>();
  for (const [profileId, eventId] of eventByProfile) {
    const seatEvent = eventId ?? annualSeatEvent;
    if (!seatEvent) continue;
    profilesByEvent.set(seatEvent, [...(profilesByEvent.get(seatEvent) ?? []), profileId]);
  }
  for (const [eventId, profileIds] of [...profilesByEvent].sort(([a], [b]) => a.localeCompare(b))) {
    await assertEventSeats(tx, orgId, eventId, profileIds);
  }
}

/**
 * An existing application keeps its own event_id: it is approved in place. Only a profile with no
 * application this year gets a new one, in the caller's scope. A profile with applications to
 * several events is ambiguous. Returns each profile's application event (null: annual).
 *
 * Every event the batch writes into (the existing applications' events, and the year's event for a
 * new one) is read FOR UPDATE in one statement, after the application locks. One archived event
 * refuses the whole batch before any write (ADR-132), so an archive in flight waits for it or wins.
 */
async function approveScopeApplications(
  tx: PromoteTx,
  orgId: string,
  userIds: string[],
  scope: PromoteScope,
): Promise<Map<string, string | null>> {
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
  const scopeEventId = scope.eventId ?? null;
  const newEventId = missing.length > 0 ? scopeEventId : null;
  const eventByProfile = new Map<string, string | null>([
    ...existing.map((row) => [row.userId, row.eventId] as const),
    ...missing.map((userId) => [userId, scopeEventId] as const),
  ]);
  // FOR UPDATE, with the year's main event an annual promote mirrors onto, so the whole batch's seats
  // are counted under the capacity rule before any write (playa-0i3qp.11.5.3). One statement in id
  // order: two batches cannot lock the same events in opposite orders.
  const annualSeatEvent = [...eventByProfile.values()].some((eventId) => eventId === null)
    ? await seatEventOf(tx, orgId, { eventId: null, year: scope.year })
    : null;
  await assertEventsWritable(tx, orgId, [...existing.map((row) => row.eventId), newEventId], {
    lock: "update",
    alsoLock: annualSeatEvent ? [annualSeatEvent] : [],
  });
  await assertBatchSeats(tx, orgId, eventByProfile, annualSeatEvent);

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

  if (missing.length === 0) return eventByProfile;

  const rows = missing.map((userId) => ({
    userId,
    year: scope.year,
    eventId: scopeEventId,
    orgId,
    status: "approved",
  }));
  await tx
    .insert(applications)
    .values(rows)
    .onConflictDoUpdate(
      scopeEventId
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
  return eventByProfile;
}
