/** Up to two-letter initials from a display name (same behavior across member scenes). */
export function memberDisplayInitials(name?: string | null): string {
  if (!name) return '?';
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return initials || '?';
}
