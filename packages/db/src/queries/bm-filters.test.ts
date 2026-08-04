import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockExecute = vi.fn();
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { execute: (...args: unknown[]) => mockExecute(...args) },
}));

import { bmPlayaStats, listBmEvents } from "./bm";

/** Render the captured sql`` object to a string so assertions read the real query. */
function renderedSql(callIndex = 0): { sql: string; params: unknown[] } {
  const chunk = mockExecute.mock.calls[callIndex]?.[0];
  const q = new PgDialect().sqlToQuery(chunk);
  return { sql: q.sql, params: q.params };
}

describe("listBmEvents occurrence filters (PLA-1016)", () => {
  beforeEach(() => {
    mockExecute.mockReset();
    // One row so availability stays "ok" and no follow-up queries fire.
    mockExecute.mockResolvedValue([
      {
        uid: "e1",
        year: 2026,
        title: "t",
        description: null,
        event_type: null,
        occurrence_set: [],
        all_day: false,
        other_location: null,
        url: null,
        hosted_by_camp_name: null,
        located_at_art_name: null,
        total: 1,
      },
    ]);
  });

  it("emits no occurrence EXISTS when no time filter is requested", async () => {
    await listBmEvents({ year: 2026 });
    expect(renderedSql().sql).not.toContain("jsonb_array_elements");
  });

  it("filters by playa-local day", async () => {
    await listBmEvents({ year: 2026, day: "2026-09-01" });
    const { sql, params } = renderedSql();
    expect(sql).toContain("jsonb_array_elements");
    expect(sql).toContain("AT TIME ZONE");
    expect(params).toContain("America/Los_Angeles");
    expect(params).toContain("2026-09-01");
  });

  it("renders a non-wrapping hour window as an AND range", async () => {
    await listBmEvents({ year: 2026, startHourFrom: 9, startHourTo: 12 });
    const { sql, params } = renderedSql();
    // [from, to) with from <= to: hour >= from AND hour < to
    expect(sql).toMatch(/>= \$\d+ AND[\s\S]*< \$\d+/);
    expect(params).toEqual(expect.arrayContaining([9, 12]));
  });

  it("renders a midnight-wrapping window (22→2) as an OR", async () => {
    await listBmEvents({ year: 2026, startHourFrom: 22, startHourTo: 2 });
    const { sql, params } = renderedSql();
    expect(sql).toMatch(/>= \$\d+ OR[\s\S]*< \$\d+/);
    expect(params).toEqual(expect.arrayContaining([22, 2]));
  });

  it("day + wrapping window spans into the following date (that day's night)", async () => {
    await listBmEvents({ year: 2026, day: "2026-09-01", startHourFrom: 22, startHourTo: 2 });
    const { sql, params } = renderedSql();
    // evening leg on the day itself, small-hours leg on day + 1
    expect(sql).toContain("::date + 1");
    expect(params).toEqual(expect.arrayContaining(["2026-09-01", 22, 2]));
  });

  it("a filtered miss reports ok, not not_published, when the year has data", async () => {
    mockExecute.mockReset();
    mockExecute
      .mockResolvedValueOnce([]) // filtered page: no rows
      .mockResolvedValueOnce([{ count: 2326 }]); // year-wide count: data exists

    const r = await listBmEvents({ year: 2026, eventType: "Music/Party", day: "2026-09-01" });
    expect(r.total).toBe(0);
    // "nothing matched your filter" must not read as "the year is unpublished"
    expect(r.availability).toEqual({ state: "ok" });
  });

  it("an unfiltered empty year still gets the sync-state explanation", async () => {
    mockExecute.mockReset();
    mockExecute
      .mockResolvedValueOnce([]) // no rows
      .mockResolvedValueOnce([]) // bm_sync_runs: never synced
      .mockResolvedValueOnce([]); // fallback year lookup

    const r = await listBmEvents({ year: 2026 });
    expect(r.availability.state).toBe("never_synced");
  });

  it("rejects equal hour bounds (empty window) instead of silently matching nothing", async () => {
    await expect(listBmEvents({ year: 2026, startHourFrom: 5, startHourTo: 5 })).rejects.toThrow(/empty window/);
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("ignores a lone hour bound rather than emitting a vacuous EXISTS", async () => {
    await listBmEvents({ year: 2026, startHourFrom: 9 });
    expect(renderedSql().sql).not.toContain("jsonb_array_elements");
  });
});

describe("bmPlayaStats (PLA-1016)", () => {
  beforeEach(() => mockExecute.mockReset());

  it("aggregates totals, type histogram, local start hours, and hub camps", async () => {
    mockExecute
      .mockResolvedValueOnce([{ events: 2326, camps: 1195, art: 328 }])
      .mockResolvedValueOnce([{ label: "Music/Party", count: 604 }])
      .mockResolvedValueOnce([{ hour: 17, count: 556 }])
      .mockResolvedValueOnce([{ name: "Center Camp", events: 28 }]);

    const stats = await bmPlayaStats(2026);
    expect(stats).toMatchObject({
      year: 2026,
      totals: { events: 2326, camps: 1195, art: 328 },
      eventTypes: [{ label: "Music/Party", count: 604 }],
      startHours: [{ hour: 17, count: 556 }],
      topHostCamps: [{ name: "Center Camp", events: 28 }],
      availability: { state: "ok" },
    });
    // Hour histogram converts through the playa timezone, not the server's.
    const hourQuery = new PgDialect().sqlToQuery(mockExecute.mock.calls[2][0]);
    expect(hourQuery.sql).toContain("AT TIME ZONE");
    expect(hourQuery.params).toContain("America/Los_Angeles");
  });
});
