/** Resolve `?focus=` share deep-link target against loaded shifts (PLA-346).
 * Trims whitespace so share/query ids with padding still match.
 * Only `id` is required for lookup; callers may pass fuller shift rows. */
export function resolveShiftFocusTarget<T extends { id: string }>(
  focusShiftId: string | undefined,
  shifts: T[],
): T | null {
  const id = focusShiftId?.trim();
  if (!id) return null;
  return shifts.find((s) => s.id === id) ?? null;
}
