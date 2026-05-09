/**
 * Validates if a member can be assigned to a shift based on their travel dates.
 */
export function validateShiftAssignment(
  shiftDate: string,
  memberDates: { arrival_date: string | null; departure_date: string | null },
): { valid: true } | { valid: false; error: string } {
  const { arrival_date, departure_date } = memberDates;

  if (!arrival_date && !departure_date) {
    return { valid: true };
  }

  const shift = new Date(shiftDate);

  if (arrival_date) {
    const arrival = new Date(arrival_date);
    if (shift < arrival) {
      return { valid: false, error: "Member arrives after this shift date" };
    }
  }

  if (departure_date) {
    const departure = new Date(departure_date);
    if (shift > departure) {
      return { valid: false, error: "Member departs before this shift date" };
    }
  }

  return { valid: true };
}
