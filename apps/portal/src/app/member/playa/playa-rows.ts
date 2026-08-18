import type { BmArt, BmEvent } from "./actions";

/** Drop cache/store rows that would throw on filter or sort (PLA-1092). */
export function usableArt(art: Array<BmArt | null | undefined>): BmArt[] {
  return art.filter((piece): piece is BmArt => typeof piece?.name === "string");
}

export function usableEvents(events: Array<BmEvent | null | undefined>): BmEvent[] {
  return events.filter(
    (event): event is BmEvent => typeof event?.title === "string" && Array.isArray(event.occurrenceSet),
  );
}
