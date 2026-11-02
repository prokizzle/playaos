import { sql } from "drizzle-orm";

import type { Tx } from "../plan-limits";
import { shiftSignups, shifts } from "../schema/schema";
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
/** Fill all free slots under the caller's null-capacity policy, without creating signups. */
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
  const promoted = await tx.execute<{ id: string }>(sql`
    with queued as (
      select ${shiftSignups.id} as id, ${shiftSignups.waitlistedAt} as waitlisted_at
      from ${shiftSignups}
      where ${shiftSignups.orgId} = ${orgId} and ${shiftSignups.shiftId} = ${shiftId}
        and ${shiftSignups.canceledAt} is null and ${shiftSignups.waitlistedAt} is not null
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
