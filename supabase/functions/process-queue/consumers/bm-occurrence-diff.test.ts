// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  buildOccurrenceRows,
  diffFromSnapshot,
  emptySnapshot,
  formatPushBody,
  isBootstrapSnapshot,
  occurrenceKey,
  sumCounts,
  type PreSyncSnapshot,
} from "./bm-occurrence-diff";

const makeSnapshot = (partial: Partial<PreSyncSnapshot> = {}): PreSyncSnapshot => ({
  ...emptySnapshot(),
  ...partial,
});

describe("bm-occurrence-diff", () => {
  it("sums counts", () => {
    expect(sumCounts({ camps: 0, art: 0, events: 0, occurrences: 0 })).toBe(0);
    expect(sumCounts({ camps: 1, art: 2, events: 3, occurrences: 4 })).toBe(10);
  });

  it("detects bootstrap snapshots", () => {
    expect(isBootstrapSnapshot(emptySnapshot())).toBe(true);
    expect(
      isBootstrapSnapshot(makeSnapshot({ occurrenceKeys: new Set([occurrenceKey("e", "2026-08-25T18:00:00Z", 2026)]) })),
    ).toBe(true);
    expect(isBootstrapSnapshot(makeSnapshot({ campUids: new Set(["c1"]) }))).toBe(false);
  });

  it("diffs new unique ids including duplicates in post", () => {
    const preKey = occurrenceKey("e1", "2026-08-25T18:00:00Z", 2026);
    const newKey = occurrenceKey("e1", "2026-08-26T20:00:00Z", 2026);
    const pre = makeSnapshot({
      campUids: new Set(["c1"]),
      eventUids: new Set(["e1"]),
      occurrenceKeys: new Set([preKey]),
    });
    const result = diffFromSnapshot(pre, {
      campUids: ["c1", "c2", "c2"],
      artUids: ["a1"],
      eventUids: ["e1"],
      occurrenceKeys: [preKey, newKey, newKey],
    });
    expect(result).toEqual({ camps: 1, art: 1, events: 0, occurrences: 1 });
  });

  it("formats push bodies", () => {
    expect(formatPushBody({ camps: 3, art: 1, events: 0, occurrences: 0 })).toBe(
      "3 new camps placed • 1 new art piece",
    );
    expect(formatPushBody({ camps: 0, art: 0, events: 5, occurrences: 12 })).toBe(
      "5 new events • 12 new event times",
    );
    expect(formatPushBody({ camps: 1, art: 0, events: 0, occurrences: 0 })).toBe("1 new camp placed");
    expect(formatPushBody({ camps: 0, art: 0, events: 0, occurrences: 0 })).toBe("");
  });

  it("builds occurrence rows from event occurrence_set", () => {
    const rows = buildOccurrenceRows([
      {
        uid: "e1",
        year: 2026,
        occurrence_set: [
          { start_time: "2026-08-25T18:00:00-07:00", end_time: "2026-08-25T19:00:00-07:00" },
          { start_time: "bad", end_time: "also-bad" },
          { start_time: "2026-08-25T18:00:00-07:00", end_time: "2026-08-25T19:00:00-07:00" },
        ],
      },
    ]);
    expect(rows).toEqual([
      {
        event_uid: "e1",
        year: 2026,
        start_time: "2026-08-25T18:00:00-07:00",
        end_time: "2026-08-25T19:00:00-07:00",
        date: "2026-08-25",
      },
    ]);
  });

  it("collapses offset-equivalent start times for the same event year", () => {
    const rows = buildOccurrenceRows([
      {
        uid: "e1",
        year: 2026,
        occurrence_set: [
          { start_time: "2026-08-25T18:00:00-07:00", end_time: "2026-08-25T19:00:00-07:00" },
          { start_time: "2026-08-26T01:00:00Z", end_time: "2026-08-26T02:00:00Z" },
        ],
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(occurrenceKey("e1", "2026-08-25T18:00:00-07:00", 2026)).toBe(
      occurrenceKey("e1", "2026-08-26T01:00:00Z", 2026),
    );
  });
});
