import { and, asc, desc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import {
  eventParticipations,
  events,
  profiles,
  rvAmperageTotals,
  shelterAssignments,
  shelterOccupancy,
  shelters,
  shelterTypeDistribution,
} from "../schema/schema";

// Mirrors the shelters_shelter_type_check CHECK constraint (schema.ts).
type ShelterType = "rv" | "shiftpod" | "tent" | "hexayurt" | "other" | "car" | "truck" | "van" | "trailer";

/**
 * Event scope for a shelter read or write (ADR-132). The caller resolves it first. With `eventId`
 * only that event's rows match and `year` labels rows that store none; without it, only annual
 * (`event_id IS NULL`) rows match, filtered by `year` when given.
 */
export interface ShelterScope {
  eventId?: string;
  year?: number;
}

type ShelterFilters = ShelterScope & {
  ownerId?: string;
  shelterType?: ShelterType;
};

type ShelterAssignmentFilters = {
  shelterId?: string;
  userId?: string;
  eventId?: string;
};

function requireLegacyYear(year: number | null, label?: number): number {
  const value = year ?? label ?? null;
  if (value === null) throw new Error("Legacy shelter record is missing its year");
  return value;
}

function shelterInScope(eventId: string | undefined): SQL {
  return eventId ? eq(shelters.eventId, eventId) : isNull(shelters.eventId);
}

/** `shelterInScope`, and on the annual path with a `year` only that year's shelters. */
function shelterInYearedScope(scope: ShelterScope): SQL {
  if (scope.eventId || scope.year === undefined) return shelterInScope(scope.eventId);
  return and(isNull(shelters.eventId), eq(shelters.year, scope.year)) as SQL;
}

function assignmentInScope(eventId: string | undefined): SQL {
  return eventId ? eq(shelterAssignments.eventId, eventId) : isNull(shelterAssignments.eventId);
}

/**
 * `assignmentInScope`, and on the annual path with a `year` only assignments in that year's annual
 * shelters. Assignments store no year, so the year comes from the parent shelter, in the same org.
 */
function assignmentInYearedScope(orgId: string, scope: ShelterScope): SQL {
  if (scope.eventId || scope.year === undefined) return assignmentInScope(scope.eventId);
  // A query builder, not a raw `sql` subquery: the relational query builder (`findFirst`) rewrites
  // every column inside a raw `sql` where chunk to the root table's alias, which would turn
  // `shelters.year` into a non-existent `shelter_assignments` column. A builder chunk is left alone.
  const yearShelters = new QueryBuilder()
    .select({ id: shelters.id })
    .from(shelters)
    .where(and(eq(shelters.orgId, orgId), isNull(shelters.eventId), eq(shelters.year, scope.year)));
  return and(isNull(shelterAssignments.eventId), inArray(shelterAssignments.shelterId, yearShelters)) as SQL;
}

/**
 * Whether a member may hold or own a place in an event's shelter: the event is published and their
 * participation is confirmed and attending (same rule as portal-data `hasEventShelterEligibility`).
 */
export async function isEventShelterEligible(
  orgId: string,
  eventId: string,
  profileId: string,
  db: Pick<typeof dbAdmin, "select"> = dbAdmin,
): Promise<boolean> {
  const [row] = await db
    .select({ id: eventParticipations.id })
    .from(eventParticipations)
    .innerJoin(
      events,
      and(eq(events.id, eventParticipations.eventId), eq(events.orgId, orgId), eq(events.status, "published")),
    )
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
        eq(eventParticipations.status, "confirmed"),
        eq(eventParticipations.attendanceResponse, "attending"),
      ),
    )
    .limit(1);
  return !!row;
}

/**
 * Get a shelter by ID.
 */
export async function getShelterById(id: string, orgId: string, scope: ShelterScope = {}) {
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(shelterInYearedScope(scope), eq(shelters.id, id), eq(shelters.orgId, orgId)),
    with: {
      profile_ownerUserId: {
        columns: { id: true, name: true, email: true },
      },
    },
  });
  return shelter ? { ...shelter, year: requireLegacyYear(shelter.year, scope.year) } : undefined;
}

/**
 * Get a shelter by owner user ID.
 */
export async function getShelterByOwnerId(ownerId: string, orgId: string, scope: ShelterScope = {}) {
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(shelterInYearedScope(scope), eq(shelters.ownerUserId, ownerId), eq(shelters.orgId, orgId)),
  });
  return shelter ? { ...shelter, year: requireLegacyYear(shelter.year, scope.year) } : undefined;
}

/**
 * List shelters with optional filters.
 */
export async function listShelters(orgId: string, filters: ShelterFilters = {}) {
  const conditions: SQL[] = [shelterInScope(filters.eventId), eq(shelters.orgId, orgId)];

  if (filters.ownerId) {
    conditions.push(eq(shelters.ownerUserId, filters.ownerId));
  }
  if (filters.shelterType) {
    conditions.push(eq(shelters.shelterType, filters.shelterType));
  }
  if (filters.year && !filters.eventId) {
    conditions.push(eq(shelters.year, filters.year));
  }

  const rows = await dbAdmin.query.shelters.findMany({
    where: and(...conditions),
    with: {
      profile_ownerUserId: {
        columns: { id: true, name: true, email: true },
      },
    },
  });
  return rows.map((shelter) => ({ ...shelter, year: requireLegacyYear(shelter.year, filters.year) }));
}

/**
 * List the shelters placed in one canonical event (ADR-128), org-scoped. The annual readers
 * above only see `event_id IS NULL` rows; this is their event counterpart. `year` is provenance
 * here and may be null on an event row, so it is returned as stored.
 */
export async function listEventShelters(
  orgId: string,
  eventId: string,
  filters: Pick<ShelterFilters, "ownerId" | "shelterType"> = {},
) {
  const conditions: SQL[] = [eq(shelters.orgId, orgId), eq(shelters.eventId, eventId)];
  if (filters.ownerId) conditions.push(eq(shelters.ownerUserId, filters.ownerId));
  if (filters.shelterType) conditions.push(eq(shelters.shelterType, filters.shelterType));

  return dbAdmin.query.shelters.findMany({
    where: and(...conditions),
    with: {
      profile_ownerUserId: {
        columns: { id: true, name: true, email: true },
      },
    },
  });
}

/**
 * Admin table/map projection. Page shelters before loading their assignments. With `eventId`
 * only that event's shelters and placements; otherwise the year's annual shelters.
 */
export async function listAdminShelters(
  orgId: string,
  filters: { year: number; eventId?: string; limit?: number; offset?: number },
) {
  const shelterRows = await dbAdmin
    .select({
      id: shelters.id,
      orgId: shelters.orgId,
      year: shelters.year,
      eventId: shelters.eventId,
      name: shelters.name,
      shelterType: shelters.shelterType,
      ownerUserId: shelters.ownerUserId,
      ownerName: profiles.name,
      maxOccupants: shelters.maxOccupants,
      rvLengthFt: shelters.rvLengthFt,
      rvAmperage: shelters.rvAmperage,
      shelterLengthFt: shelters.shelterLengthFt,
      shelterWidthFt: shelters.shelterWidthFt,
      shelterHeightFt: shelters.shelterHeightFt,
      needsPower: shelters.needsPower,
      needsPumping: shelters.needsPumping,
      shelterDescription: shelters.shelterDescription,
      mapX: shelters.mapX,
      mapY: shelters.mapY,
    })
    .from(shelters)
    .leftJoin(profiles, and(eq(profiles.id, shelters.ownerUserId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(shelters.orgId, orgId),
        filters.eventId
          ? eq(shelters.eventId, filters.eventId)
          : and(isNull(shelters.eventId), eq(shelters.year, filters.year)),
      ),
    )
    .orderBy(desc(shelters.createdAt), asc(shelters.id))
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);

  if (shelterRows.length === 0) return [];

  const assignmentRows = await dbAdmin
    .select({
      id: shelterAssignments.id,
      shelterId: shelterAssignments.shelterId,
      userId: shelterAssignments.userId,
      isOwner: shelterAssignments.isOwner,
      status: shelterAssignments.status,
      memberId: profiles.id,
      memberName: profiles.name,
    })
    .from(shelterAssignments)
    .leftJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        assignmentInScope(filters.eventId),
        inArray(
          shelterAssignments.shelterId,
          shelterRows.map((shelter) => shelter.id),
        ),
      ),
    )
    .orderBy(asc(shelterAssignments.shelterId), asc(shelterAssignments.id));

  const assignmentsByShelter = new Map<string, typeof assignmentRows>();
  for (const assignment of assignmentRows) {
    const assignments = assignmentsByShelter.get(assignment.shelterId) ?? [];
    assignments.push(assignment);
    assignmentsByShelter.set(assignment.shelterId, assignments);
  }

  return shelterRows.map(({ ownerName, ...shelter }) => ({
    ...shelter,
    year: requireLegacyYear(shelter.year, filters.year),
    ownerName,
    members: (assignmentsByShelter.get(shelter.id) ?? []).map(({ memberId, memberName, ...assignment }) => ({
      ...assignment,
      member: memberId ? { id: memberId, name: memberName } : null,
    })),
  }));
}

/**
 * Get shelter assignment for a user: the event's with `scope.eventId`, otherwise an annual one,
 * in `scope.year`'s shelters when given.
 */
export async function getShelterAssignment(userId: string, orgId: string, scope: ShelterScope = {}) {
  return dbAdmin.query.shelterAssignments.findFirst({
    where: and(
      assignmentInYearedScope(orgId, scope),
      eq(shelterAssignments.userId, userId),
      eq(shelterAssignments.orgId, orgId),
    ),
    with: {
      shelter: {
        columns: { id: true, name: true, shelterType: true },
      },
    },
  });
}

/**
 * List shelter assignments with optional filters.
 */
export async function listShelterAssignments(orgId: string, filters: ShelterAssignmentFilters = {}) {
  const conditions: SQL[] = [assignmentInScope(filters.eventId), eq(shelterAssignments.orgId, orgId)];

  if (filters.shelterId) {
    conditions.push(eq(shelterAssignments.shelterId, filters.shelterId));
  }
  if (filters.userId) {
    conditions.push(eq(shelterAssignments.userId, filters.userId));
  }

  return dbAdmin.query.shelterAssignments.findMany({
    where: and(...conditions),
    with: {
      profile: {
        columns: { id: true, name: true, email: true },
      },
    },
  });
}

/**
 * Create a new shelter (org-scoped). Returns the inserted row. With `eventId` the shelter belongs
 * to that event, stores no year, and `year` only labels the result; the owner must participate in
 * the event. Pass a transaction as `executor` to insert inside it, after the caller has locked the
 * owner profile and checked the event (ADR-132).
 */
export async function createShelter(
  orgId: string,
  data: {
    ownerUserId: string;
    shelterType: string;
    year: number;
    /**
     * Canonical event placement (ADR-128). The owner must participate in that event
     * (`shelters_owner_participant_same_event_fkey`). Omitted keeps the annual (null event) row.
     */
    eventId?: string | null;
    name?: string | null;
    maxOccupants?: number | null;
    rvLengthFt?: number | null;
    rvAmperage?: number | null;
    shelterLengthFt?: number | null;
    shelterWidthFt?: number | null;
    shelterHeightFt?: number | null;
    needsPower?: boolean | null;
    needsPumping?: boolean | null;
    shelterDescription?: string | null;
  },
  executor: Pick<Tx, "insert"> = dbAdmin,
) {
  const [row] = await executor
    .insert(shelters)
    .values({
      orgId,
      ownerUserId: data.ownerUserId,
      shelterType: data.shelterType,
      year: data.eventId ? null : data.year,
      eventId: data.eventId ?? null,
      name: data.name ?? null,
      // Apply defaults only when the field is undefined; preserve an explicit
      // null so the API's nullable contract round-trips.
      maxOccupants: data.maxOccupants === undefined ? 1 : data.maxOccupants,
      rvLengthFt: data.rvLengthFt ?? null,
      rvAmperage: data.rvAmperage ?? null,
      shelterLengthFt: data.shelterLengthFt != null ? String(data.shelterLengthFt) : null,
      shelterWidthFt: data.shelterWidthFt != null ? String(data.shelterWidthFt) : null,
      shelterHeightFt: data.shelterHeightFt != null ? String(data.shelterHeightFt) : null,
      needsPower: data.needsPower === undefined ? false : data.needsPower,
      needsPumping: data.needsPumping === undefined ? false : data.needsPumping,
      shelterDescription: data.shelterDescription ?? null,
    })
    .returning();
  if (!row) throw new Error("Shelter insert returned no row");
  return { ...row, year: requireLegacyYear(row.year, data.year) };
}

/**
 * Lock a shelter in `scope` FOR NO KEY UPDATE and return its `event_id`, or undefined when no
 * shelter with that id is in the scope. NO KEY UPDATE, not FOR UPDATE: assignment and fee inserts
 * take the shelter FOR KEY SHARE through their foreign keys, and only a delete needs to block them
 * (context/knowledge/patterns/event-row-lock-order.md). Callers check the event after this.
 */
export async function lockShelterInScope(
  tx: Pick<Tx, "select">,
  orgId: string,
  id: string,
  scope: ShelterScope = {},
): Promise<{ eventId: string | null } | undefined> {
  const [row] = await tx
    .select({ eventId: shelters.eventId })
    .from(shelters)
    .where(and(shelterInYearedScope(scope), eq(shelters.id, id), eq(shelters.orgId, orgId)))
    .limit(1)
    .for("no key update");
  return row ? { eventId: row.eventId ?? null } : undefined;
}

/**
 * Lock a member's assignment to one shelter in `scope` FOR NO KEY UPDATE and return its
 * `event_id`, or undefined when there is none. Same mode rule as `lockShelterInScope`.
 */
export async function lockMemberAssignmentInScope(
  tx: Pick<Tx, "select">,
  orgId: string,
  memberId: string,
  shelterId: string,
  scope: ShelterScope = {},
): Promise<{ eventId: string | null } | undefined> {
  const [row] = await tx
    .select({ eventId: shelterAssignments.eventId })
    .from(shelterAssignments)
    .where(
      and(
        eq(shelterAssignments.userId, memberId),
        eq(shelterAssignments.shelterId, shelterId),
        eq(shelterAssignments.orgId, orgId),
        assignmentInYearedScope(orgId, scope),
      ),
    )
    .limit(1)
    .for("no key update");
  return row ? { eventId: row.eventId ?? null } : undefined;
}

/**
 * Update an existing shelter (org-scoped). Returns the updated row, or
 * undefined if no shelter with that id exists in the org.
 */
export async function updateShelterById(
  id: string,
  orgId: string,
  data: {
    name?: string | null;
    maxOccupants?: number;
    rvLengthFt?: number | null;
    rvAmperage?: number | null;
    shelterLengthFt?: number | null;
    shelterWidthFt?: number | null;
    shelterHeightFt?: number | null;
    needsPower?: boolean;
    needsPumping?: boolean;
    shelterDescription?: string | null;
  },
  scope: ShelterScope = {},
  executor: Pick<Tx, "query" | "update"> = dbAdmin,
) {
  const updates: Partial<typeof shelters.$inferInsert> = {};
  if (data.name !== undefined) updates.name = data.name;
  if (data.maxOccupants !== undefined) updates.maxOccupants = data.maxOccupants;
  if (data.rvLengthFt !== undefined) updates.rvLengthFt = data.rvLengthFt;
  if (data.rvAmperage !== undefined) updates.rvAmperage = data.rvAmperage;
  if (data.shelterLengthFt !== undefined)
    updates.shelterLengthFt = data.shelterLengthFt != null ? String(data.shelterLengthFt) : null;
  if (data.shelterWidthFt !== undefined)
    updates.shelterWidthFt = data.shelterWidthFt != null ? String(data.shelterWidthFt) : null;
  if (data.shelterHeightFt !== undefined)
    updates.shelterHeightFt = data.shelterHeightFt != null ? String(data.shelterHeightFt) : null;
  if (data.needsPower !== undefined) updates.needsPower = data.needsPower;
  if (data.needsPumping !== undefined) updates.needsPumping = data.needsPumping;
  if (data.shelterDescription !== undefined) updates.shelterDescription = data.shelterDescription;

  // No fields to update → an empty `.set()` generates invalid SQL. Return the
  // existing row unchanged instead (route also rejects empty bodies at 400).
  if (Object.keys(updates).length === 0) {
    const shelter = await executor.query.shelters.findFirst({
      where: and(shelterInYearedScope(scope), eq(shelters.id, id), eq(shelters.orgId, orgId)),
    });
    return shelter ? { ...shelter, year: requireLegacyYear(shelter.year, scope.year) } : undefined;
  }

  const [row] = await executor
    .update(shelters)
    .set(updates)
    .where(and(shelterInYearedScope(scope), eq(shelters.id, id), eq(shelters.orgId, orgId)))
    .returning();
  return row ? { ...row, year: requireLegacyYear(row.year, scope.year) } : undefined;
}

/**
 * Assign a member to a shelter. Mirrors the portal `adminAssignToShelter`
 * action: org-scoped, transactional, rejects a duplicate (shelter, member)
 * pairing.
 *
 * Returns `{ notFound: true }` when the shelter doesn't exist in the org (or,
 * with `eventId`, in that event; with only `year`, among that year's annual shelters), `{ memberNotFound: true }` when the member is
 * not in the org or, for an event shelter, not a confirmed attending participant
 * of a published event, `{ conflict: true }` when the member is already assigned
 * to that shelter, and otherwise `{ assignment }` with the inserted row.
 */
export async function assignMemberToShelter(
  orgId: string,
  shelterId: string,
  memberId: string,
  scope: ShelterScope = {},
  executor?: Tx,
) {
  const { eventId } = scope;
  // On the caller's transaction when given (it has already taken the locks), else on its own.
  const run = async (tx: Tx) => {
    const shelter = await tx.query.shelters.findFirst({
      where: and(shelterInYearedScope(scope), eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
      columns: { id: true },
    });
    if (!shelter) {
      return {
        conflict: false as const,
        notFound: true as const,
        memberNotFound: false as const,
        assignment: undefined,
      };
    }

    // Validate the member belongs to this org before FK-referencing the profile
    // in an assignment row (PLA-764).
    const member = await tx.query.profiles.findFirst({
      where: and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)),
      columns: { id: true },
    });
    if (!member || (eventId && !(await isEventShelterEligible(orgId, eventId, memberId, tx)))) {
      return {
        conflict: false as const,
        notFound: false as const,
        memberNotFound: true as const,
        assignment: undefined,
      };
    }

    const existing = await tx.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.shelterId, shelterId),
        eq(shelterAssignments.userId, memberId),
        eq(shelterAssignments.orgId, orgId),
        assignmentInScope(eventId),
      ),
      columns: { id: true },
    });
    if (existing) {
      return {
        conflict: true as const,
        notFound: false as const,
        memberNotFound: false as const,
        assignment: undefined,
      };
    }

    const [assignment] = await tx
      .insert(shelterAssignments)
      .values({ shelterId, eventId: eventId ?? null, userId: memberId, isOwner: false, status: "confirmed", orgId })
      .returning();

    return { conflict: false as const, notFound: false as const, memberNotFound: false as const, assignment };
  };
  return executor ? run(executor) : dbAdmin.transaction(run);
}

/**
 * Update the status of a member's shelter assignment (org-scoped). A member can
 * hold multiple shelter assignments, so the target assignment is identified by
 * `(memberId, shelterId)` — updating only that one row rather than every
 * assignment the member has. Returns the updated row, or undefined when no
 * matching assignment exists in the org (or, with `eventId`, in that event; with
 * only `year`, in that year's annual shelters). The caller checks event-shelter
 * eligibility before setting an occupied status.
 */
export async function updateMemberShelterStatus(
  orgId: string,
  memberId: string,
  shelterId: string,
  status: "pending" | "confirmed" | "invited" | "declined",
  scope: ShelterScope = {},
  executor: Pick<Tx, "update"> = dbAdmin,
) {
  const [row] = await executor
    .update(shelterAssignments)
    .set({ status })
    .where(
      and(
        eq(shelterAssignments.userId, memberId),
        eq(shelterAssignments.shelterId, shelterId),
        eq(shelterAssignments.orgId, orgId),
        assignmentInYearedScope(orgId, scope),
      ),
    )
    .returning();
  return row;
}

/**
 * Get shelter occupancy view data.
 * This view shows shelters with their occupants.
 */
export async function getShelterOccupancy(orgId: string, shelterId?: string) {
  const conditions: SQL[] = [eq(shelterOccupancy.orgId, orgId)];

  if (shelterId) {
    conditions.push(eq(shelterOccupancy.shelterId, shelterId));
  }

  return dbAdmin
    .select()
    .from(shelterOccupancy)
    .where(and(...conditions));
}

/**
 * Get RV amperage totals view data.
 */
export async function getRvAmperageTotals(orgId: string) {
  return dbAdmin.select().from(rvAmperageTotals).where(eq(rvAmperageTotals.orgId, orgId));
}

/**
 * Get shelter type distribution view data.
 */
export async function getShelterTypeDistribution(orgId: string) {
  return dbAdmin.select().from(shelterTypeDistribution).where(eq(shelterTypeDistribution.orgId, orgId));
}
