import { and, eq, sql } from "drizzle-orm";

import type { Tx } from "../plan-limits";
import { eventParticipations, events, organizations, profiles, shiftSignups, shifts } from "../schema/schema";
import { hasShiftStarted, resolveSelfSignupCapacity } from "./shift-policy";

export type LockedShiftRow = {
  id: string;
  event_id: string | null;
  shift_date: string;
  start_time: string | null;
  max_slots: number | null;
  year: number;
  is_published: boolean | null;
};
/** Every writer locks parents in the same order before changing capacity or signup occupancy. */
export async function lockShiftRows(tx: Tx, orgId: string, ids: string[]): Promise<LockedShiftRow[]> {
  const sorted = [...new Set(ids)].sort();
  if (!sorted.length) return [];
  return [
    ...(await tx.execute<LockedShiftRow>(sql`
    select ${shifts.id}, ${shifts.eventId}, ${shifts.shiftDate}, ${shifts.startTime}, ${shifts.maxSlots}, ${shifts.year}, ${shifts.isPublished}
    from ${shifts}
    where ${shifts.orgId} = ${orgId} and ${shifts.id} in (${sql.join(
      sorted.map((id) => sql`${id}`),
      sql`, `,
    )})
    order by ${shifts.id} for update
  `)),
  ];
}
/** A member's participation row as seen under the signup lock. */
export type LockedShiftParticipation = {
  profile_id: string;
  status: string;
  attendance_response: string | null;
  arrival_date: string | null;
  departure_date: string | null;
};

/**
 * The one participation rule for event shifts (playa-0i3qp.5): confirmed and not `not_attending`.
 * Signup, promotion and seat release all decide on it; `activeParticipationSql` is its SQL twin.
 */
export function isActiveParticipationStatus(
  status: string | null | undefined,
  attendanceResponse: string | null | undefined,
): boolean {
  return status === "confirmed" && attendanceResponse !== "not_attending";
}

/** SQL twin of `isActiveParticipationStatus` over the `event_participations` columns. Keep in step. */
const activeParticipationSql = sql`${eventParticipations.status} = 'confirmed'
  and ${eventParticipations.attendanceResponse} is distinct from 'not_attending'`;

/** Whether a locked participation row may hold the event's shifts. A missing row never may. */
export function participatesInShiftEvent(row: LockedShiftParticipation | undefined): boolean {
  return isActiveParticipationStatus(row?.status, row?.attendance_response);
}

/** A capacity change refused because it is below the shift's active (seated) signups. */
export class ShiftCapacityBelowSignupsError extends Error {
  constructor(
    public readonly activeSignups: number,
    public readonly requestedCapacity: number,
  ) {
    super(
      `Capacity ${requestedCapacity} is below the ${activeSignups} member(s) already signed up; remove signups first`,
    );
    this.name = "ShiftCapacityBelowSignupsError";
  }
}

/** Active (seated) signups on a shift. Call under the shift lock for a value that stays true. */
export async function countActiveShiftSignups(tx: Tx, orgId: string, shiftId: string): Promise<number> {
  const [row] = await tx.execute<{ active: number }>(sql`
    select count(*)::int as active from ${shiftSignups}
    where ${shiftSignups.orgId} = ${orgId} and ${shiftSignups.shiftId} = ${shiftId}
      and ${shiftSignups.canceledAt} is null and ${shiftSignups.waitlistedAt} is null
  `);
  return Number(row?.active ?? 0);
}

/** An event-tagged shift refused a member who does not participate in the event. */
export class ShiftParticipationRequiredError extends Error {
  constructor() {
    super("Member is not a participant of this shift's event");
    this.name = "ShiftParticipationRequiredError";
  }
}

export interface LockedShiftForSignup {
  shift: LockedShiftRow;
  /** Participation rows of the requested profiles in the shift's event; empty for an annual shift. */
  participations: Map<string, LockedShiftParticipation>;
  /** The shift's event timezone, or null for an annual shift (callers keep the camp default). */
  eventTimeZone: string | null;
}

/**
 * Lock a shift for inserting signups (playa-0i3qp.5).
 *
 * Global lock order for every shifts/participation writer:
 * organizations → profiles (by id) → lockMemberYear → events → event_participations → shifts (by id) → shift_signups.
 *
 * A signup insert reaches the org, profile and participation rows through its foreign keys
 * (implicit FOR KEY SHARE at insert time). Writers that hold one of those rows FOR UPDATE and then
 * want a later lock (an organizer decision under the org lock, a member or admin edit under the
 * profile lock, leaving an event under the participation lock) would deadlock with an insert that
 * already holds the shift. So this takes those parents up front, in order: the org row FOR KEY
 * SHARE, the target and actor profiles FOR KEY SHARE, the target participations FOR SHARE (which
 * also makes the status read authoritative), then the shift FOR UPDATE.
 *
 * `profileIds` are the members being signed up; `actorProfileIds` are the `signed_up_by` profiles.
 * Returns undefined for a missing shift, or one whose event changed between the read and the lock.
 */
export async function lockShiftForSignup(
  tx: Tx,
  orgId: string,
  shiftId: string,
  profileIds: string[],
  options: { actorProfileIds?: string[] } = {},
): Promise<LockedShiftForSignup | undefined> {
  const [current] = await tx
    .select({ eventId: shifts.eventId, timezone: events.timezone })
    .from(shifts)
    .leftJoin(events, and(eq(events.id, shifts.eventId), eq(events.orgId, orgId)))
    .where(and(eq(shifts.orgId, orgId), eq(shifts.id, shiftId)));
  if (!current) return undefined;
  await tx.execute(sql`select 1 from ${organizations} where ${organizations.id} = ${orgId} for key share`);
  const fkProfiles = [...new Set([...profileIds, ...(options.actorProfileIds ?? [])])].sort();
  if (fkProfiles.length) {
    await tx.execute(sql`
      select 1 from ${profiles}
      where ${profiles.orgId} = ${orgId} and ${profiles.id} in (${sql.join(
        fkProfiles.map((id) => sql`${id}`),
        sql`, `,
      )})
      order by ${profiles.id} for key share
    `);
  }
  const participations = new Map<string, LockedShiftParticipation>();
  const sortedProfiles = [...new Set(profileIds)].sort();
  if (current.eventId && sortedProfiles.length) {
    const rows = await tx.execute<LockedShiftParticipation>(sql`
      select ${eventParticipations.profileId}, ${eventParticipations.status}, ${eventParticipations.attendanceResponse},
        ${eventParticipations.arrivalDate}, ${eventParticipations.departureDate}
      from ${eventParticipations}
      where ${eventParticipations.orgId} = ${orgId} and ${eventParticipations.eventId} = ${current.eventId}
        and ${eventParticipations.profileId} in (${sql.join(
          sortedProfiles.map((id) => sql`${id}`),
          sql`, `,
        )})
      order by ${eventParticipations.profileId} for share
    `);
    // Postgres returns uuids in lowercase; key the map by the ids the caller passed, whatever their case.
    const byProfile = new Map(rows.map((row) => [row.profile_id.toLowerCase(), row]));
    for (const id of profileIds) {
      const row = byProfile.get(id.toLowerCase());
      if (row) participations.set(id, row);
    }
  }
  const [shift] = await lockShiftRows(tx, orgId, [shiftId]);
  if (!shift || shift.event_id !== current.eventId) return undefined;
  return { shift, participations, eventTimeZone: current.eventId ? (current.timezone ?? null) : null };
}

/**
 * Fill all free slots under the caller's null-capacity policy, without creating signups. On an
 * event shift a queued member who no longer participates is passed over and left queued; the
 * next eligible member is promoted (playa-0i3qp.5). Participation is read, not locked: a member
 * leaving concurrently is still active here and their seat is released by that leave afterwards.
 */
export async function promoteShiftWaitlist(
  tx: Tx,
  orgId: string,
  shiftId: string,
  options: {
    /** Null means unlimited; omission preserves the canonical self-service default. */
    nullCapacity?: number | null;
    /** Event-local time for operational shifts; legacy callers retain the camp timezone. */
    timeZone?: string;
  } = {},
): Promise<string[]> {
  const [shift] = await lockShiftRows(tx, orgId, [shiftId]);
  if (
    !shift ||
    hasShiftStarted({ shiftDate: shift.shift_date, startTime: shift.start_time, timeZone: options.timeZone })
  )
    return [];
  const nullCapacity = options.nullCapacity === undefined ? resolveSelfSignupCapacity(null) : options.nullCapacity;
  const capacity = shift.max_slots ?? nullCapacity;
  const limit =
    capacity === null
      ? sql`all`
      : sql`greatest(0, ${capacity} - (
    select count(*)::int from ${shiftSignups}
    where ${shiftSignups.orgId} = ${orgId} and ${shiftSignups.shiftId} = ${shiftId}
      and ${shiftSignups.canceledAt} is null and ${shiftSignups.waitlistedAt} is null
  ))`;
  const eligible = shift.event_id
    ? sql`and exists (
        select 1 from ${eventParticipations}
        where ${eventParticipations.orgId} = ${orgId} and ${eventParticipations.eventId} = ${shift.event_id}
          and ${eventParticipations.profileId} = ${shiftSignups.userId} and ${activeParticipationSql}
      )`
    : sql``;
  const promoted = await tx.execute<{ id: string }>(sql`
    with queued as (
      select ${shiftSignups.id} as id, ${shiftSignups.waitlistedAt} as waitlisted_at
      from ${shiftSignups}
      where ${shiftSignups.orgId} = ${orgId} and ${shiftSignups.shiftId} = ${shiftId}
        and ${shiftSignups.canceledAt} is null and ${shiftSignups.waitlistedAt} is not null
        ${eligible}
      order by ${shiftSignups.waitlistedAt}, ${shiftSignups.id}
      limit ${limit}
      for update
    ), promoted as (
      update ${shiftSignups} set waitlisted_at = null
      where ${shiftSignups.id} in (select id from queued)
        and ${shiftSignups.orgId} = ${orgId} and ${shiftSignups.shiftId} = ${shiftId}
        and ${shiftSignups.canceledAt} is null and ${shiftSignups.waitlistedAt} is not null
      returning ${shiftSignups.id} as id
    )
    select promoted.id from promoted inner join queued on queued.id = promoted.id
    order by queued.waitlisted_at, queued.id
  `);
  return promoted.map((row) => row.id);
}
