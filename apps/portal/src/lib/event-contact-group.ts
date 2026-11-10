/**
 * The Google contact group label for one event (ADR-132). Event names are not unique per org (only
 * `(org_id, slug)` is), and `findOrCreateContactGroup` matches groups by name, so the label carries
 * the slug: two events named "Burn" never share a group.
 */
export function eventContactGroupLabel(event: { name: string; slug: string }): string {
  return `${event.name} (${event.slug})`;
}
