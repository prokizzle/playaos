import { type ApiRequestOptions, api } from '@/lib/api';
import { runEventScoped, withEventId } from '@/lib/event-scope';
import type { ShiftItem, ShiftsResponse } from '@/types/shifts';

/**
 * `eventId` is the event the write is for, captured when the member acted (a queued write replays
 * with the event it was made in, not today's pick). Null lets the server pick its single event.
 */
export async function executeSignUpForShift(
  shiftId: string,
  options?: ApiRequestOptions,
  eventId: string | null = null,
): Promise<void> {
  await runEventScoped(
    (request) =>
      api.post(
        withEventId('/api/member/shifts', request.eventId),
        { shiftId },
        { ...request.options, ...options },
      ),
    { kind: 'pinned', eventId },
  );
}

export async function executeCancelShift(
  signupId: string,
  options?: ApiRequestOptions,
  eventId: string | null = null,
): Promise<void> {
  await runEventScoped(
    (request) =>
      api.delete(
        withEventId(`/api/member/shifts?signupId=${signupId}`, request.eventId),
        undefined,
        {
          ...request.options,
          ...options,
        },
      ),
    { kind: 'pinned', eventId },
  );
}

interface ApiShift
  extends Omit<ShiftItem, 'startTime' | 'endTime' | 'type' | 'maxSlots' | 'signupStatus'> {
  startTime: string | null;
  endTime: string | null;
  maxSlots?: number | null;
  signupStatus?: string | null;
  type?: { id: string; name: string; description?: string | null } | null;
}

interface ApiShiftsResponse {
  shifts: ApiShift[];
  profile?: { arrivalDate?: string | null; departureDate?: string | null; status?: string | null };
}

/** GET /api/member/shifts for `eventId` (null: the server's single event). */
export async function fetchShifts(
  type: 'available' | 'my-shifts',
  dateFrom: string,
  eventId: string | null,
): Promise<ShiftsResponse> {
  const params = new URLSearchParams({ type, date: dateFrom });
  const response = await runEventScoped(
    (request) =>
      api.get<ApiShiftsResponse>(
        withEventId(`/api/member/shifts?${params}`, request.eventId),
        request.options,
      ),
    { kind: 'pinned', eventId },
  );
  return {
    shifts: response.shifts.map((shift) => ({
      ...shift,
      startTime: shift.startTime ?? '',
      endTime: shift.endTime ?? '',
      maxSlots: shift.maxSlots ?? undefined,
      signupStatus: shift.signupStatus ?? undefined,
      type: shift.type
        ? { ...shift.type, description: shift.type.description ?? undefined }
        : undefined,
    })),
    ...(response.profile
      ? {
          profile: {
            arrivalDate: response.profile.arrivalDate ?? undefined,
            departureDate: response.profile.departureDate ?? undefined,
            status: response.profile.status ?? undefined,
          },
        }
      : {}),
  };
}
