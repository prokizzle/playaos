import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const h = vi.hoisted(() => ({
  event: {
    getEventDailyHeadcount: vi.fn(),
    getEventRvAmperageTotals: vi.fn(),
    getEventBuildWeekHeadcount: vi.fn(),
    getEventStrikeCrewHeadcount: vi.fn(),
    getEventTshirtSizeTotals: vi.fn(),
    getEventSapSummary: vi.fn(),
    getEventTicketGaps: vi.fn(),
    getEventShelterOccupancy: vi.fn(),
  },
  mockSapDayTotals: vi.fn(),
  mockShelterSummary: vi.fn(),
  mockCountUnsure: vi.fn(),
  mockSelect: vi.fn(),
  selectResults: [] as unknown[][],
  wheres: [] as unknown[],
}));

vi.mock("@playa-os/db", () => ({
  ...h.event,
  annualRows: (table: { year: unknown }, year: number) => ({ annualRows: [table.year, year] }),
}));
vi.mock("@playa-os/portal-data/queries/event-logistics", () => ({
  countUnsureDateMembers: h.mockCountUnsure,
  getEventSapDayTotals: h.mockSapDayTotals,
}));
vi.mock("@playa-os/portal-data/queries/shelters", () => ({ getShelterOccupancySummaryByType: h.mockShelterSummary }));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy({ __table: prop }, { get: (_t, col) => `${prop}.${String(col)}` });
        }
        return target[prop];
      },
      has: () => true,
    }),
);
vi.mock("@playa-os/db/schema", () => schema);
vi.mock("drizzle-orm", () => ({
  and: (...conditions: unknown[]) => ({ and: conditions }),
  or: (...conditions: unknown[]) => ({ or: conditions }),
  eq: (left: unknown, right: unknown) => ({ eq: [left, right] }),
  isNull: (left: unknown) => ({ isNull: left }),
  sql: () => "sql",
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      const result = h.selectResults.shift() ?? [];
      const query = Promise.resolve(result) as Promise<unknown[]> & Record<string, unknown>;
      query.from = () => query;
      query.innerJoin = () => query;
      query.where = (where: unknown) => {
        h.wheres.push(where);
        return query;
      };
      query.orderBy = () => query;
      query.limit = () => query;
      return query;
    },
  },
}));

const { loadLogisticsData } = await import("./logistics-data");

const EVENT_SCOPE = eventScopeFixture({ id: "event-a", name: "Event A" });
const ANNUAL_SCOPE = { kind: "annual" as const, year: 2037 };

beforeEach(() => {
  vi.clearAllMocks();
  h.selectResults = [];
  h.wheres = [];
  h.event.getEventDailyHeadcount.mockResolvedValue([]);
  h.event.getEventRvAmperageTotals.mockResolvedValue([]);
  h.event.getEventBuildWeekHeadcount.mockResolvedValue(undefined);
  h.event.getEventStrikeCrewHeadcount.mockResolvedValue(undefined);
  h.event.getEventTshirtSizeTotals.mockResolvedValue([]);
  h.event.getEventSapSummary.mockResolvedValue(undefined);
  h.event.getEventTicketGaps.mockResolvedValue([]);
  h.event.getEventShelterOccupancy.mockResolvedValue([]);
  h.mockSapDayTotals.mockResolvedValue({ dayCount: 0, totalSlots: 0 });
  h.mockShelterSummary.mockResolvedValue([]);
  h.mockCountUnsure.mockResolvedValue(0);
});

describe("loadLogisticsData — event scope", () => {
  it("reads every projection for the selected event only, never the annual tables", async () => {
    await loadLogisticsData("org-1", EVENT_SCOPE);

    for (const helper of Object.values(h.event)) {
      expect(helper).toHaveBeenCalledWith("org-1", "event-a");
    }
    expect(h.mockSapDayTotals).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.mockCountUnsure).toHaveBeenCalledWith("org-1", EVENT_SCOPE);
    expect(h.mockShelterSummary).not.toHaveBeenCalled();
    expect(h.wheres).toEqual([]);
  });

  it("maps the event views and uses day-slot SAP totals when the event has them", async () => {
    h.event.getEventBuildWeekHeadcount.mockResolvedValueOnce({ buildWindowCount: 9, confirmedBuildCrew: 6 });
    h.event.getEventStrikeCrewHeadcount.mockResolvedValueOnce({ strikeCrewCount: 7 });
    h.event.getEventSapSummary.mockResolvedValueOnce({ totalAllocated: 10, assignedCount: 4 });
    h.mockSapDayTotals.mockResolvedValueOnce({ dayCount: 3, totalSlots: 15 });
    h.event.getEventTicketGaps.mockResolvedValueOnce([{ userId: "a" }, { userId: "b" }]);
    h.mockCountUnsure.mockResolvedValueOnce(5);
    h.event.getEventShelterOccupancy.mockResolvedValueOnce([
      { shelterId: "s-1", shelterType: "rv", occupantCount: 2, maxOccupants: 4 },
      { shelterId: "s-2", shelterType: "tent", occupantCount: 1, maxOccupants: 2 },
      { shelterId: "s-3", shelterType: "rv", occupantCount: 3, maxOccupants: 4 },
    ]);

    const data = await loadLogisticsData("org-1", EVENT_SCOPE);

    expect(data.buildWeek).toEqual({ count: 9, confirmed: 6 });
    expect(data.strikeCrewCount).toBe(7);
    expect(data.sap).toEqual({ allocated: 15, assigned: 4 });
    expect(data.ticketGapCount).toBe(2);
    expect(data.unsureDateCount).toBe(5);
    expect(data.shelterTypeSummaries.map((s) => [s.type, s.shelterCount, s.occupantCount])).toEqual([
      ["rv", 2, 5],
      ["tent", 1, 1],
    ]);
  });

  it("renders the event T-shirt totals in size order, XS..3XL, unknown sizes last", async () => {
    h.event.getEventTshirtSizeTotals.mockResolvedValueOnce([
      { size: "2XL", count: 1 },
      { size: "Unknown", count: 2 },
      { size: "L", count: 3 },
      { size: "3XL", count: 4 },
      { size: null, count: 5 },
      { size: "S", count: 6 },
      { size: "XS", count: 7 },
      { size: "XL", count: 8 },
      { size: "M", count: 9 },
    ]);

    const data = await loadLogisticsData("org-1", EVENT_SCOPE);

    expect(data.tshirtSizes.map((row) => row.size)).toEqual(["XS", "S", "M", "L", "XL", "2XL", "3XL", null, "Unknown"]);
  });

  it("falls back to the event's single SAP allocation without day slots", async () => {
    h.event.getEventSapSummary.mockResolvedValueOnce({ totalAllocated: 10, assignedCount: 4 });

    const data = await loadLogisticsData("org-1", EVENT_SCOPE);

    expect(data.sap).toEqual({ allocated: 10, assigned: 4 });
  });
});

describe("loadLogisticsData — annual scope", () => {
  it("keys the year tables to the scope year and reads no event projection", async () => {
    h.selectResults = [
      [],
      [],
      [{ sapCount: 9, confirmedBuildWeek: 6 }],
      [{ strikeCrewCount: 7 }],
      [],
      [{ totalAllocated: 12 }],
      [{ count: 5 }],
      [{ count: 2 }],
      [{ dayCount: 0, totalSlots: 0 }],
    ];

    const data = await loadLogisticsData("org-1", ANNUAL_SCOPE);

    expect(data.buildWeek).toEqual({ count: 9, confirmed: 6 });
    expect(data.sap).toEqual({ allocated: 12, assigned: 5 });
    expect(data.ticketGapCount).toBe(2);
    expect(h.mockCountUnsure).toHaveBeenCalledWith("org-1", ANNUAL_SCOPE);
    expect(h.mockShelterSummary).toHaveBeenCalledWith("org-1");
    // The SAP tables read the year's annual rows only (playa-0i3qp.11.100).
    for (const table of ["sapAllocations", "sapAssignments", "sapDayAllocations"]) {
      expect(JSON.stringify(h.wheres)).toContain(`{"annualRows":["${table}.year",2037]}`);
    }
    expect(JSON.stringify(h.wheres)).toContain('"memberCampYears.year",2037');
    for (const helper of Object.values(h.event)) expect(helper).not.toHaveBeenCalled();
  });
});
