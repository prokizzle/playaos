/**
 * Grouping for the member Past list (playa-0i3qp.11.2.68). Pure, with no database import, so client
 * and server shapers share it.
 */
export interface PastResourceGroup<T> {
  year: number;
  documents: T[];
}

/** Group past resource rows by year, keeping the input order within and across years. */
export function groupPastResources<T extends { year: number }>(rows: readonly T[]): PastResourceGroup<T>[] {
  const groups: PastResourceGroup<T>[] = [];
  for (const row of rows) {
    const group = groups.find((entry) => entry.year === row.year);
    if (group) group.documents.push(row);
    else groups.push({ year: row.year, documents: [row] });
  }
  return groups;
}

export interface PastResourceSection<T> {
  /** The event the section's resources belong to; null for annual resources. Sections key on it. */
  eventId: string | null;
  /** The event's name, for the sub-heading only; null for annual resources. */
  eventName: string | null;
  documents: T[];
}

/** The label for a section's sub-heading: its event, or "General" for annual resources. */
export const GENERAL_SECTION_LABEL = "General";

/**
 * A year's resources split by source, in input order. A year with one source is one section that
 * needs no sub-heading; with several (two events, or an event and annual resources) each section is
 * headed by its event's name, or {@link GENERAL_SECTION_LABEL}. Sections key on the event id, so two
 * same-named events of a year stay apart.
 */
export function pastResourceSections<T>(
  documents: readonly T[],
  sourceOf: (doc: T) => { eventId: string | null; eventName: string | null },
): PastResourceSection<T>[] {
  const sections: PastResourceSection<T>[] = [];
  for (const doc of documents) {
    const { eventId, eventName } = sourceOf(doc);
    const section = sections.find((entry) => entry.eventId === eventId);
    if (section) section.documents.push(doc);
    else sections.push({ eventId, eventName, documents: [doc] });
  }
  return sections;
}
