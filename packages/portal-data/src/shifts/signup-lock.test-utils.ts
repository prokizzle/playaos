import type { LockedShiftForSignup, LockedShiftParticipation } from "../../../db/src/queries/shift-queue";
import { lockShiftRows } from "../../../db/src/queries/shift-queue";

interface FakeParticipationRow {
  status?: string | null;
  attendanceResponse?: string | null;
  arrivalDate?: string | null;
  departureDate?: string | null;
}

interface FakeTx {
  query?: {
    eventParticipations?: { findFirst?: (...args: unknown[]) => Promise<FakeParticipationRow | undefined> };
    events?: { findFirst?: (...args: unknown[]) => Promise<{ timezone?: string | null } | undefined> };
  };
}

/**
 * Unit-test double for `lockShiftForSignup`: the real `lockShiftRows` on the test's fake
 * `tx.execute`, and each participation from the test's `eventParticipations.findFirst` mock,
 * called with `{ profileId }`. Lock order itself is covered by the local-Postgres tests.
 */
export async function fakeLockShiftForSignup(
  tx: unknown,
  orgId: string,
  shiftId: string,
  profileIds: string[],
): Promise<LockedShiftForSignup | undefined> {
  const [shift] = await lockShiftRows(tx as Parameters<typeof lockShiftRows>[0], orgId, [shiftId]);
  if (!shift) return undefined;
  const participations = new Map<string, LockedShiftParticipation>();
  const findFirst = (tx as FakeTx).query?.eventParticipations?.findFirst;
  if (shift.event_id && findFirst) {
    for (const profileId of [...new Set(profileIds)].sort()) {
      const row = await findFirst({ profileId, eventId: shift.event_id, orgId });
      if (!row) continue;
      participations.set(profileId, {
        profile_id: profileId,
        status: row.status ?? "pending",
        attendance_response: row.attendanceResponse ?? null,
        arrival_date: row.arrivalDate ?? null,
        departure_date: row.departureDate ?? null,
      });
    }
  }
  // The real lock reads the event's timezone with the event row; the double takes it from the
  // test's `events.findFirst` mock, when that mock returns one.
  const event = shift.event_id
    ? await (tx as FakeTx).query?.events?.findFirst?.({ eventId: shift.event_id })
    : undefined;
  return { shift, participations, eventTimeZone: event?.timezone ?? null };
}
