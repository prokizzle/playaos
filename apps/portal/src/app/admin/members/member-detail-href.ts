/**
 * The member detail link for the scope the members table rendered (#2352 review). The token rides
 * as `?scope=` (the param the members API uses, not `?eventId=`, which middleware would persist into
 * the shared selection), so the detail page opens on the table's event rather than whatever event
 * another tab selected since. No token (an unrenderable scope) links bare and the page falls back
 * to the request's selection.
 */
export function memberDetailHref(memberId: string, scopeToken: string | null): string {
  const path = `/admin/members/${memberId}`;
  return scopeToken ? `${path}?${new URLSearchParams({ scope: scopeToken })}` : path;
}
