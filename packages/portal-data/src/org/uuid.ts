/** UUIDs compare case-insensitively; Postgres returns them lowercase but a caller may not send them so. */
export function sameUuid(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
