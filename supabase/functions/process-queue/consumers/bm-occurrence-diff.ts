/**
 * Pure diff + notification-copy helpers for BM occurrence sync (PLA-1183).
 * Ported from waffles-admin ADR-0002 (`sync-burn-data/diff.ts`).
 */

export interface PreSyncSnapshot {
  campUids: Set<string>;
  artUids: Set<string>;
  eventUids: Set<string>;
  /** Composite keys: `${event_uid}|${year}|${normalized_start_iso}` via occurrenceKey() */
  occurrenceKeys: Set<string>;
}

export interface PostSyncIds {
  campUids: string[];
  artUids: string[];
  eventUids: string[];
  occurrenceKeys: string[];
}

export interface NewCounts {
  camps: number;
  art: number;
  events: number;
  occurrences: number;
}

export const emptySnapshot = (): PreSyncSnapshot => ({
  campUids: new Set(),
  artUids: new Set(),
  eventUids: new Set(),
  occurrenceKeys: new Set(),
});

export const isBootstrapSnapshot = (s: PreSyncSnapshot): boolean =>
  s.campUids.size === 0 && s.artUids.size === 0 && s.eventUids.size === 0;

export const sumCounts = (c: NewCounts): number => c.camps + c.art + c.events + c.occurrences;

const countNewUnique = (pre: Set<string>, post: string[]): number => {
  const uniquePost = new Set(post);
  let count = 0;
  for (const id of uniquePost) {
    if (!pre.has(id)) count += 1;
  }
  return count;
};

/** Count IDs in `post` that aren't in `pre`, per category. */
export const diffFromSnapshot = (pre: PreSyncSnapshot, post: PostSyncIds): NewCounts => ({
  camps: countNewUnique(pre.campUids, post.campUids),
  art: countNewUnique(pre.artUids, post.artUids),
  events: countNewUnique(pre.eventUids, post.eventUids),
  occurrences: countNewUnique(pre.occurrenceKeys, post.occurrenceKeys),
});

/** Format a NewCounts as a single push body, e.g. "3 new camps placed • 1 new art piece". */
export const formatPushBody = (c: NewCounts): string => {
  const parts: string[] = [];
  if (c.camps > 0) {
    parts.push(`${c.camps} new camp${c.camps === 1 ? "" : "s"} placed`);
  }
  if (c.art > 0) parts.push(`${c.art} new art piece${c.art === 1 ? "" : "s"}`);
  if (c.events > 0) {
    parts.push(`${c.events} new event${c.events === 1 ? "" : "s"}`);
  }
  if (c.occurrences > 0) {
    parts.push(`${c.occurrences} new event time${c.occurrences === 1 ? "" : "s"}`);
  }
  return parts.join(" • ");
};

const ISO_DATETIME_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d/;

export interface OccurrenceRow {
  event_uid: string;
  year: number;
  start_time: string;
  end_time: string;
  date: string;
}

export function occurrenceKey(eventUid: string, startTime: string, year: number): string {
  const instant = Date.parse(startTime);
  const normalized = Number.isFinite(instant) ? new Date(instant).toISOString() : startTime;
  return `${eventUid}|${year}|${normalized}`;
}

/** Flatten event occurrence_set JSON into bm_occurrences rows (year-scoped). */
export function buildOccurrenceRows(
  events: Array<{ uid: unknown; year: unknown; occurrence_set?: unknown }>,
): OccurrenceRow[] {
  const byKey = new Map<string, OccurrenceRow>();
  for (const event of events) {
    const uid = typeof event.uid === "string" ? event.uid : null;
    const year = typeof event.year === "number" ? event.year : null;
    if (!uid || year === null) continue;
    const set = Array.isArray(event.occurrence_set) ? event.occurrence_set : [];
    for (const raw of set) {
      if (!raw || typeof raw !== "object") continue;
      const occ = raw as { start_time?: unknown; end_time?: unknown };
      const start = typeof occ.start_time === "string" ? occ.start_time : "";
      const end = typeof occ.end_time === "string" ? occ.end_time : "";
      if (!ISO_DATETIME_RE.test(start) || !ISO_DATETIME_RE.test(end)) continue;
      if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end))) continue;
      const dateMatch = start.match(/^(\d{4}-\d{2}-\d{2})/);
      const key = occurrenceKey(uid, start, year);
      byKey.set(key, {
        event_uid: uid,
        year,
        start_time: start,
        end_time: end,
        date: dateMatch?.[1] ?? start.slice(0, 10),
      });
    }
  }
  return [...byKey.values()];
}
