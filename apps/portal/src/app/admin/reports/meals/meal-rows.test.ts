import { beforeEach, describe, expect, it, vi } from "vitest";

import { type EventScopeFixture, eventScopeFixture } from "@/__tests__/event-scope-fixture";

const h = vi.hoisted(() => ({
  mockEventPresence: vi.fn(),
  mockSelect: vi.fn(),
  mockPhaseBounds: vi.fn(),
  /** Right-hand values passed to every `eq/gte/lte(...)` in the annual query. */
  rights: [] as unknown[],
}));

vi.mock("@playa-os/portal-data/queries/event-logistics", () => ({ getEventDailyPresence: h.mockEventPresence }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.mockSelect } }));
vi.mock("@playa-os/portal-data/queries/event-phase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/queries/event-phase")>()),
  getEventPhaseBounds: h.mockPhaseBounds,
}));
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  const record =
    (fn: (l: never, r: never) => unknown) =>
    (left: unknown, right: unknown): unknown => {
      h.rights.push(right);
      return fn(left as never, right as never);
    };
  return { ...actual, eq: record(actual.eq), gte: record(actual.gte), lte: record(actual.lte) };
});

const { loadMealReport } = await import("./meal-rows");

function annualQuery(rows: unknown[]) {
  const query = { from: vi.fn(), where: vi.fn(), orderBy: vi.fn().mockResolvedValue(rows) };
  query.from.mockReturnValue(query);
  query.where.mockReturnValue(query);
  return query;
}

const eventA = { id: "event-a", name: "Burn 2030", slug: "burn-2030", startDate: "2030-08-25", endDate: "2030-09-02" };
const eventScope = (overrides: Partial<EventScopeFixture["event"]> = {}) =>
  eventScopeFixture({ ...eventA, ...overrides }, 2030);

describe("loadMealReport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.rights.length = 0;
  });

  it("reads the selected event's presence over the whole build..strike window", async () => {
    h.mockEventPresence.mockResolvedValue([
      // Build Week day before the event start, a burn day, and a Strike day after the end.
      { dateValue: "2030-08-21", totalPresent: 4, vegans: 1, vegetarians: 0, glutenFree: 0 },
      { dateValue: "2030-08-25", totalPresent: 12, vegans: 1, vegetarians: 2, glutenFree: 3 },
      { dateValue: "2030-09-07", totalPresent: 3, vegans: 0, vegetarians: 1, glutenFree: 0 },
    ]);

    const report = await loadMealReport("org-1", eventScope());

    // start-5 .. end+7: the buckets event_daily_headcount never reached.
    expect(h.mockEventPresence).toHaveBeenCalledWith("org-1", "event-a", "2030-08-20", "2030-09-09");
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(h.mockPhaseBounds).not.toHaveBeenCalled();
    expect(report).toEqual({
      status: "ready",
      burn: { start: "2030-08-25", end: "2030-09-02" },
      days: [
        { dateValue: "2030-08-21", totalPresent: 4, vegans: 1, vegetarians: 0, glutenFree: 0 },
        { dateValue: "2030-08-25", totalPresent: 12, vegans: 1, vegetarians: 2, glutenFree: 3 },
        { dateValue: "2030-09-07", totalPresent: 3, vegans: 0, vegetarians: 1, glutenFree: 0 },
      ],
    });
  });

  it("uses the start date as a one-day burn when the event has no end date", async () => {
    h.mockEventPresence.mockResolvedValue([]);
    const report = await loadMealReport("org-1", eventScope({ endDate: null }));
    expect(h.mockEventPresence).toHaveBeenCalledWith("org-1", "event-a", "2030-08-20", "2030-09-01");
    expect(report).toEqual({ status: "ready", burn: { start: "2030-08-25", end: "2030-08-25" }, days: [] });
  });

  it("reports an undated event without querying", async () => {
    const report = await loadMealReport("org-1", eventScope({ startDate: null, endDate: null }));
    expect(report).toEqual({ status: "undated_event" });
    expect(h.mockEventPresence).not.toHaveBeenCalled();
  });

  it("keeps the annual view on the annual path, bounded by the scope year", async () => {
    h.mockSelect.mockReturnValue(
      annualQuery([
        { dateValue: null, totalPresent: 5, vegans: null, vegetarians: null, glutenFree: null },
        { dateValue: "2027-08-30", totalPresent: null, vegans: 2, vegetarians: null, glutenFree: null },
      ]),
    );
    h.mockPhaseBounds.mockResolvedValue({ start: "2027-08-29", end: "2027-09-06" });

    const report = await loadMealReport("org-1", { kind: "annual", year: 2027 });

    expect(h.mockEventPresence).not.toHaveBeenCalled();
    expect(h.mockPhaseBounds).toHaveBeenCalledWith("org-1", 2027);
    expect(h.rights).toEqual(["org-1", "2027-01-01", "2027-12-31"]);
    expect(report).toEqual({
      status: "ready",
      burn: { start: "2027-08-29", end: "2027-09-06" },
      days: [{ dateValue: "2027-08-30", totalPresent: 0, vegans: 2, vegetarians: 0, glutenFree: 0 }],
    });
  });
});
