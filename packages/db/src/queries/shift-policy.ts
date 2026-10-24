import { fromZonedTime } from "date-fns-tz";

export const SHIFT_TIMEZONE = "America/Los_Angeles";

/** Effective capacity for the existing self-service signup/cancellation policy. */
export function resolveSelfSignupCapacity(maxSlots: number | null): number {
  return maxSlots ?? 6;
}

/** Pacific calendar dates and optional start times govern the self-service window. */
export function hasShiftStarted(shift: { shiftDate: string; startTime: string | null }, now = new Date()): boolean {
  const today = now.toLocaleDateString("sv-SE", { timeZone: SHIFT_TIMEZONE });
  return (
    shift.shiftDate < today ||
    (!!shift.startTime && now >= fromZonedTime(`${shift.shiftDate}T${shift.startTime}`, SHIFT_TIMEZONE))
  );
}
