import { describe, expect, it } from "vitest";

import { eventIdsInLockOrder } from "./event-lock-order";

describe("eventIdsInLockOrder", () => {
  it("orders mixed-case ids as PostgreSQL orders uuids", () => {
    const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    // A plain sort puts "BBBB…" before "aaaa…".
    expect([b.toUpperCase(), a].sort()).toEqual([b.toUpperCase(), a]);
    expect(eventIdsInLockOrder([b.toUpperCase(), a])).toEqual([a, b]);
  });

  it("drops a duplicate that differs only in case", () => {
    const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    expect(eventIdsInLockOrder([a.toUpperCase(), a])).toEqual([a]);
  });
});
