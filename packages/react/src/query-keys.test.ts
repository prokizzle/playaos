import { describe, expect, it } from "vitest";

import { keys } from "./query-keys";

describe("query-keys", () => {
  it("exports stable root key", () => {
    expect(keys.all).toEqual(["@playaos"]);
  });

  it("members keys include params in list/get", () => {
    expect(keys.members.all()).toEqual(["@playaos", "members"]);
    expect(keys.members.list()).toEqual(["@playaos", "members", "list", undefined]);
    expect(keys.members.list({ role: "admin", status: "active" })).toEqual([
      "@playaos",
      "members",
      "list",
      { role: "admin", status: "active" },
    ]);
    expect(keys.members.get("id-1")).toEqual(["@playaos", "members", "get", "id-1"]);
  });

  it("applications list carries filters", () => {
    expect(keys.applications.all()).toEqual(["@playaos", "applications"]);
    expect(keys.applications.list()).toEqual(["@playaos", "applications", "list", undefined]);
    expect(keys.applications.list({ status: "pending", year: 2026 })).toEqual([
      "@playaos",
      "applications",
      "list",
      { status: "pending", year: 2026 },
    ]);
    // Two same-year events never share a cache entry (ADR-132).
    expect(keys.applications.list({ year: 2026, eventId: "event-a" })).not.toEqual(
      keys.applications.list({ year: 2026, eventId: "event-b" }),
    );
  });

  it("dues and shifts list helpers", () => {
    expect(keys.dues.all()).toEqual(["@playaos", "dues"]);
    expect(keys.dues.list()).toEqual(["@playaos", "dues", "list", undefined]);
    expect(keys.shifts.all()).toEqual(["@playaos", "shifts"]);
    expect(keys.shifts.list()).toEqual(["@playaos", "shifts", "list", undefined]);
    expect(keys.dues.list({ userId: "u1", year: 2026 })).toEqual([
      "@playaos",
      "dues",
      "list",
      { userId: "u1", year: 2026 },
    ]);
    expect(keys.shifts.list({ year: 2026, publishedOnly: true })).toEqual([
      "@playaos",
      "shifts",
      "list",
      { year: 2026, publishedOnly: true },
    ]);
  });

  it("normalizes list params at the query-key boundary", () => {
    const duesParams = { userId: "u1", year: 2026, ignored: "runtime-extra" };
    const firstDuesKey = keys.dues.list(duesParams);
    const secondDuesKey = keys.dues.list({ userId: "u1", year: 2026 });

    expect(JSON.stringify(firstDuesKey)).toBe(JSON.stringify(secondDuesKey));
    expect(firstDuesKey[3]).toEqual({ userId: "u1", year: 2026 });
    expect(firstDuesKey[3]).not.toBe(duesParams);

    const shiftParams = { year: 2026, fromDate: "2026-08-24", toDate: "2026-09-01", publishedOnly: true };
    const shiftKey = keys.shifts.list(shiftParams);

    expect(shiftKey[3]).toEqual({
      year: 2026,
      fromDate: "2026-08-24",
      toDate: "2026-09-01",
      publishedOnly: true,
    });
    expect(shiftKey[3]).not.toBe(shiftParams);
  });

  it("keeps eventId in the shifts cache key so same-year events never share an entry", () => {
    const first = keys.shifts.list({ year: 2027, eventId: "event-1" });
    const second = keys.shifts.list({ year: 2027, eventId: "event-2" });

    expect(first[3]).toEqual({ year: 2027, eventId: "event-1" });
    expect(JSON.stringify(first)).not.toBe(JSON.stringify(second));
    expect(JSON.stringify(first)).not.toBe(JSON.stringify(keys.shifts.list({ year: 2027 })));
  });

  it("org keys", () => {
    expect(keys.org.all()).toEqual(["@playaos", "org"]);
    expect(keys.org.get()).toEqual(["@playaos", "org", "get"]);
  });
});
