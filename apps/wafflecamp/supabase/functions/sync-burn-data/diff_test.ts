// Run with: deno test supabase/functions/sync-burn-data/diff_test.ts
//
// These tests cover the pure logic in diff.ts. The Supabase-touching parts of
// sync-burn-data (snapshotPreSync, notifyNewBurnData) are integration concerns
// and aren't covered here — they're exercised by triggering the function end-to-end.

import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  diffFromSnapshot,
  emptySnapshot,
  formatPushBody,
  isBootstrapSnapshot,
  type PreSyncSnapshot,
  sumCounts,
} from "./diff.ts";

const makeSnapshot = (
  overrides: Partial<PreSyncSnapshot> = {},
): PreSyncSnapshot => ({
  ...emptySnapshot(),
  ...overrides,
});

Deno.test("sumCounts adds the four categories", () => {
  assertEquals(sumCounts({ camps: 0, art: 0, events: 0, occurrences: 0 }), 0);
  assertEquals(sumCounts({ camps: 1, art: 2, events: 3, occurrences: 4 }), 10);
});

Deno.test("isBootstrapSnapshot is true only when camps + art + events are all empty", () => {
  assertEquals(isBootstrapSnapshot(emptySnapshot()), true);
  assertEquals(
    isBootstrapSnapshot(makeSnapshot({ campUids: new Set(["a"]) })),
    false,
  );
  assertEquals(
    isBootstrapSnapshot(makeSnapshot({ artUids: new Set(["a"]) })),
    false,
  );
  assertEquals(
    isBootstrapSnapshot(makeSnapshot({ eventUids: new Set(["a"]) })),
    false,
  );
  // Occurrences alone shouldn't matter — they only exist when events exist, and we
  // care about the user-facing categories for the bootstrap guard.
  assertEquals(
    isBootstrapSnapshot(
      makeSnapshot({ occurrenceKeys: new Set(["e|2026-08-25T18:00"]) }),
    ),
    true,
  );
});

Deno.test("diffFromSnapshot returns zero when post is fully contained in pre", () => {
  const pre = makeSnapshot({
    campUids: new Set(["c1", "c2"]),
    artUids: new Set(["a1"]),
    eventUids: new Set(["e1"]),
    occurrenceKeys: new Set(["e1|2026-08-25T18:00"]),
  });
  const result = diffFromSnapshot(pre, {
    campUids: ["c1", "c2"],
    artUids: ["a1"],
    eventUids: ["e1"],
    occurrenceKeys: ["e1|2026-08-25T18:00"],
  });
  assertEquals(result, { camps: 0, art: 0, events: 0, occurrences: 0 });
});

Deno.test("diffFromSnapshot counts items in post but not in pre, per category", () => {
  const pre = makeSnapshot({
    campUids: new Set(["c1"]),
    artUids: new Set(["a1"]),
    eventUids: new Set(["e1"]),
    occurrenceKeys: new Set(["e1|2026-08-25T18:00"]),
  });
  const result = diffFromSnapshot(pre, {
    campUids: ["c1", "c2", "c3"], // 2 new
    artUids: ["a1", "a2"], // 1 new
    eventUids: ["e1"], // 0 new
    occurrenceKeys: ["e1|2026-08-25T18:00", "e1|2026-08-26T20:00"], // 1 new
  });
  assertEquals(result, { camps: 2, art: 1, events: 0, occurrences: 1 });
});

Deno.test("diffFromSnapshot counts duplicate post IDs once", () => {
  const pre = makeSnapshot({
    campUids: new Set(["c1"]),
    artUids: new Set(["a1"]),
    eventUids: new Set(["e1"]),
    occurrenceKeys: new Set(["e1|2026-08-25T18:00"]),
  });
  const result = diffFromSnapshot(pre, {
    campUids: ["c1", "c2", "c2"],
    artUids: ["a1", "a2", "a2"],
    eventUids: ["e1", "e2", "e2"],
    occurrenceKeys: [
      "e1|2026-08-25T18:00",
      "e2|2026-08-26T20:00",
      "e2|2026-08-26T20:00",
    ],
  });
  assertEquals(result, { camps: 1, art: 1, events: 1, occurrences: 1 });
});

Deno.test("diffFromSnapshot against empty pre reports all post items as new (bootstrap case)", () => {
  const result = diffFromSnapshot(emptySnapshot(), {
    campUids: ["c1", "c2"],
    artUids: ["a1"],
    eventUids: ["e1"],
    occurrenceKeys: ["e1|2026-08-25T18:00"],
  });
  assertEquals(result, { camps: 2, art: 1, events: 1, occurrences: 1 });
});

Deno.test("formatPushBody includes only non-zero categories", () => {
  assertEquals(
    formatPushBody({ camps: 3, art: 1, events: 0, occurrences: 0 }),
    "3 new camps placed • 1 new art piece",
  );
  assertEquals(
    formatPushBody({ camps: 0, art: 0, events: 5, occurrences: 12 }),
    "5 new events • 12 new event times",
  );
  assertEquals(
    formatPushBody({ camps: 1, art: 0, events: 0, occurrences: 0 }),
    "1 new camp placed",
  );
  assertEquals(
    formatPushBody({ camps: 0, art: 1, events: 0, occurrences: 0 }),
    "1 new art piece",
  );
});

Deno.test("formatPushBody pluralizes correctly at the singular boundary", () => {
  assertEquals(
    formatPushBody({ camps: 1, art: 1, events: 1, occurrences: 1 }),
    "1 new camp placed • 1 new art piece • 1 new event • 1 new event time",
  );
  assertEquals(
    formatPushBody({ camps: 2, art: 2, events: 2, occurrences: 2 }),
    "2 new camps placed • 2 new art pieces • 2 new events • 2 new event times",
  );
});

Deno.test("formatPushBody returns empty string when nothing is new", () => {
  assertEquals(
    formatPushBody({ camps: 0, art: 0, events: 0, occurrences: 0 }),
    "",
  );
});
