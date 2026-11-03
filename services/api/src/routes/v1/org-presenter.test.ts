import { describe, expect, it } from "vitest";

import { toOrgEvent, toOrgEvents } from "./org-presenter";

const base = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Main Event",
  slug: "main-event",
  startDate: "2026-08-01",
  endDate: "2026-08-10",
};

describe("toOrgEvent", () => {
  it("maps known statuses", () => {
    for (const status of ["draft", "published", "archived"] as const) {
      expect(toOrgEvent({ ...base, status })).toEqual({ ...base, status });
    }
  });

  it("returns null for an unknown status instead of throwing", () => {
    expect(toOrgEvent({ ...base, status: "cancelled" })).toBeNull();
  });
});

describe("toOrgEvents", () => {
  it("keeps known events and drops unknown-status events without failing the list", () => {
    expect(
      toOrgEvents([
        { ...base, status: "published" },
        { ...base, id: "00000000-0000-4000-8000-000000000002", slug: "future", status: "cancelled" },
        { ...base, id: "00000000-0000-4000-8000-000000000003", slug: "old", status: "archived" },
      ]),
    ).toEqual([
      { ...base, status: "published" },
      { ...base, id: "00000000-0000-4000-8000-000000000003", slug: "old", status: "archived" },
    ]);
  });
});
