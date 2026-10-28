import { useEffect } from 'react';
import { useProfile } from '@/hooks/use-profile';
import { useMyShifts } from '@/hooks/use-shifts';
import { deleteAllShiftEvents, syncShiftEventsWithPermission } from '@/lib/shift-calendar';

/**
 * Reconciles device calendar events with admin-assigned shifts.
 *
 * - When `shift_reminders` is true (default): requests calendar permission if needed, then syncs
 * - When `shift_reminders` is false: removes all shift calendar events
 *
 * Mount once in the member shell — uses cached profile/shift queries (no extra network).
 */
export function useShiftCalendarSync(): void {
  const { data: shiftsData } = useMyShifts();
  const { data: profile } = useProfile();

  const shifts = shiftsData?.shifts;

  useEffect(() => {
    if (shifts === undefined || profile === undefined) return;

    const shiftReminders = profile.pushNotificationPrefs?.shift_reminders ?? true;

    if (shiftReminders) {
      void syncShiftEventsWithPermission(
        shifts.filter((shift) => shift.startTime && shift.endTime),
      );
      return;
    }

    void deleteAllShiftEvents();
  }, [shifts, profile]);
}

/** No-op render helper for mounting sync in the member shell. */
export function ShiftCalendarSyncEffect(): null {
  useShiftCalendarSync();
  return null;
}
