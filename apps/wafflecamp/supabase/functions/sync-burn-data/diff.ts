// Pure diff + notification-copy helpers for sync-burn-data.
// Extracted so they can be unit-tested in isolation (index.ts calls serve() at top level,
// which makes it awkward to import for tests).
// ADR: docs/adr/0002-sync-burn-data-diff-helpers.md

export interface PreSyncSnapshot {
  campUids: Set<string>;
  artUids: Set<string>;
  eventUids: Set<string>;
  /** Composite keys: `${event_uid}|${start_time}` */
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

export const sumCounts = (c: NewCounts): number =>
  c.camps + c.art + c.events + c.occurrences;

const countNewUnique = (pre: Set<string>, post: string[]): number => {
  const uniquePost = new Set(post);
  let count = 0;
  for (const id of uniquePost) {
    if (!pre.has(id)) count++;
  }
  return count;
};

/** Count IDs in `post` that aren't in `pre`, per category. */
export const diffFromSnapshot = (
  pre: PreSyncSnapshot,
  post: PostSyncIds,
): NewCounts => ({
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
    parts.push(
      `${c.occurrences} new event time${c.occurrences === 1 ? "" : "s"}`,
    );
  }
  return parts.join(" • ");
};
