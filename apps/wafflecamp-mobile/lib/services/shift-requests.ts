import { type ApiRequestOptions, api } from '@/lib/api';
import { localDateKey } from '@/lib/camp-year';
import type { ShiftItem, ShiftsResponse } from '@/types/shifts';

export async function executeSignUpForShift(
  shiftId: string,
  options?: ApiRequestOptions,
): Promise<void> {
  await api.post('/api/member/shifts', { shiftId }, options);
}

export async function executeCancelShift(
  signupId: string,
  options?: ApiRequestOptions,
): Promise<void> {
  await api.delete(`/api/member/shifts?signupId=${signupId}`, undefined, options);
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

export async function fetchShifts(
  type: 'available' | 'my-shifts',
  dateFrom = localDateKey(),
): Promise<ShiftsResponse> {
  const params = new URLSearchParams({ type, date: dateFrom });
  const response = await api.get<ApiShiftsResponse>(`/api/member/shifts?${params}`);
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
