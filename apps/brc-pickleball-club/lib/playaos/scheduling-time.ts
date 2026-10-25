/** The current availability PUT accepts minutes only. Never round existing seconds. */
export function toAvailabilityMinute(value: string): string | null {
  return /^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(value) ? value.slice(0, 5) : null;
}
