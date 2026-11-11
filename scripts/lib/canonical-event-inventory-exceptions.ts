/**
 * Inventory close (playa-0i3qp.11.5.11) for scripts/canonical-event-consumer-inventory.ts.
 *
 * A row whose owner bead is closed cannot stay `owned:`. It is reclassified by rule:
 * - `migrated`: event-aware, and no legacy-context word or migration blocker left;
 * - `not-annual`: not event-aware, and no legacy-context word or migration blocker
 *   (no year predicate, clock year or legacy-module import);
 * - `reviewed-exception` (owner ADR-132): the path is a REVIEWED_EXCEPTIONS entry;
 * - otherwise `unclassified`, which fails `--check`.
 *
 * An ACTIVE_YEAR_READERS entry (scripts/lib/active-year-readers.ts) is a reviewed exception before
 * any other rule, carrying its ratchet reason, unless an open bead owns it.
 *
 * Every owner in OWNER_RULES is in exactly one of OPEN_OWNERS or CLOSED_OWNERS; the inventory test
 * fails otherwise, so a newly closed bead has to be moved here before its rows can pass.
 */
import { ACTIVE_YEAR_READERS } from "./active-year-readers";

/** Beads still cutting their consumers over. Their rows keep `owned:<bead>`. */
export const OPEN_OWNERS: ReadonlySet<string> = new Set([
  "playa-0i3qp.11.100",
  "playa-0i3qp.11.101",
  "playa-0i3qp.11.102",
  "playa-0i3qp.11.2",
  "playa-0i3qp.11.2.62",
  "playa-0i3qp.11.2.64",
  "playa-0i3qp.11.2.66",
  "playa-0i3qp.11.2.68",
  "playa-0i3qp.11.2.69",
  "playa-0i3qp.11.3",
  "playa-0i3qp.11.3.14",
  "playa-0i3qp.11.3.21",
  "playa-0i3qp.11.3.23",
  "playa-0i3qp.11.4",
  "playa-0i3qp.11.4.20",
  "playa-0i3qp.11.4.21",
  "playa-0i3qp.11.4.23",
  "playa-0i3qp.11.99",
]);

/** Closed beads, plus the umbrella this inventory closes (playa-0i3qp.11.5). No row may name one. */
export const CLOSED_OWNERS: ReadonlySet<string> = new Set([
  "playa-0i3qp.11.3.22",
  "playa-0i3qp.11.2.65",
  "playa-0i3qp.11.3.20",
  "playa-0i3qp.11.5.16",
  "playa-0i3qp.11.10",
  "playa-0i3qp.11.2.7",
  "playa-0i3qp.11.2.8",
  "playa-0i3qp.11.2.9",
  "playa-0i3qp.11.2.10",
  "playa-0i3qp.11.2.11",
  "playa-0i3qp.11.2.12",
  "playa-0i3qp.11.2.13",
  "playa-0i3qp.11.2.14",
  "playa-0i3qp.11.2.15",
  "playa-0i3qp.11.2.16",
  "playa-0i3qp.11.2.17",
  "playa-0i3qp.11.2.18",
  "playa-0i3qp.11.2.19",
  "playa-0i3qp.11.2.20",
  "playa-0i3qp.11.2.21",
  "playa-0i3qp.11.2.22",
  "playa-0i3qp.11.2.23",
  "playa-0i3qp.11.2.24",
  "playa-0i3qp.11.2.25",
  "playa-0i3qp.11.3.4",
  "playa-0i3qp.11.3.5",
  "playa-0i3qp.11.3.6",
  "playa-0i3qp.11.3.7",
  "playa-0i3qp.11.3.8",
  "playa-0i3qp.11.3.9",
  "playa-0i3qp.11.3.10",
  "playa-0i3qp.11.3.11",
  "playa-0i3qp.11.3.12",
  "playa-0i3qp.11.3.13",
  "playa-0i3qp.11.3.16",
  "playa-0i3qp.11.4.6",
  "playa-0i3qp.11.4.7",
  "playa-0i3qp.11.4.8",
  "playa-0i3qp.11.4.9",
  "playa-0i3qp.11.4.10",
  "playa-0i3qp.11.4.11",
  "playa-0i3qp.11.4.12",
  "playa-0i3qp.11.4.13",
  "playa-0i3qp.11.5",
  "playa-0i3qp.11.5.2",
  "playa-0i3qp.11.5.3",
  "playa-0i3qp.11.5.4",
  "playa-0i3qp.11.5.5",
  // Closed with no prefix of its own: the camp-year lifecycle files it covered are reviewed
  // `camp-year-lifecycle` exceptions.
  "playa-0i3qp.11.5.6",
  "playa-0i3qp.11.5.8",
  "playa-0i3qp.11.5.9",
]);

/** Reviewed files that keep a year read by design, grouped by ADR-132 rule. Exact repo paths. */
export { REVIEWED_EXCEPTIONS } from "./canonical-event-inventory-reviewed";

const ACTIVE_YEAR_REASONS: ReadonlyMap<string, string> = new Map(
  ACTIVE_YEAR_READERS.map((reader) => [reader.path, `active-year reader (ratchet): ${reader.reason}`] as const),
);

/** The reviewed-exception reason of an ACTIVE_YEAR_READERS entry, or undefined for any other path. */
export function activeYearReaderReason(path: string): string | undefined {
  return ACTIVE_YEAR_REASONS.get(path);
}
