import type {
  LogisticsBreakdowns as ApiBreakdowns,
  DailyHeadcount as ApiHeadcount,
  LogisticsSummary as ApiSummary,
  PlayaOSClient,
} from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceClient } from "@/lib/supabase/server";

import { buildLogisticsDomain } from "./logistics";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createServiceClient: vi.fn() }));
vi.mock("@/lib/queries/travel-dates", () => ({
  getHeadcountYear: () => 2026,
  listAttendeesMissingTravelDates: vi.fn().mockResolvedValue({ members: [{ user_id: "u1" }, { user_id: "u2" }] }),
}));

const mockedCreateServiceClient = vi.mocked(createServiceClient);

const API_SUMMARY: ApiSummary = {
  year: 2026,
  eventId: null,
  buildWeekCount: 12,
  confirmedBuildWeek: 8,
  strikeCrewCount: 5,
  sapAllocated: 0,
  sapAssigned: 0,
  sapRemaining: 0,
  peakAttendance: 40,
  unsureDateCount: 2,
  ticketGapCount: 0,
  vehiclePassGapCount: 0,
};

const API_HEADCOUNT: ApiHeadcount = {
  orgId: "org-1",
  dateValue: "2026-08-30",
  totalPresent: 10,
  vegans: 1,
  vegetarians: 2,
  glutenFree: 3,
  dairyFree: 0,
  nutAllergies: 0,
  otherRestrictions: 1,
  unknownDates: 4,
  projectedPresent: 14,
};

const API_BREAKDOWNS: ApiBreakdowns = {
  eventId: null,
  rvAmperage: [{ orgId: "org-1", amperage: "30", rvCount: 2, totalLengthFt: 40 }],
  shelterTypes: [{ orgId: "org-1", shelterType: "rv", shelterCount: 2, totalCapacity: 4, currentOccupants: 3 }],
  tshirtSizes: [{ orgId: "org-1", size: "M", count: 5 }],
};

function fakeClient(client: {
  summary: () => Promise<ApiSummary>;
  headcount: () => Promise<{ data: ApiHeadcount[]; nextCursor: string | null }>;
  breakdowns: () => Promise<ApiBreakdowns>;
}): () => PlayaOSClient {
  return () => ({ logistics: client }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("logistics domain — playaos backend (PLA-1342)", () => {
  it("maps the summary tiles, daily census and breakdowns", async () => {
    const summary = vi.fn().mockResolvedValue(API_SUMMARY);
    const headcount = vi.fn().mockResolvedValue({ data: [API_HEADCOUNT], nextCursor: null });
    const breakdowns = vi.fn().mockResolvedValue(API_BREAKDOWNS);
    const domain = buildLogisticsDomain(fakeClient({ summary, headcount, breakdowns }), "playaos");

    const result = await domain.getDashboard({ year: 2026 });

    expect(summary).toHaveBeenCalledWith({ year: 2026 });
    expect(result.buildWeek).toEqual({ sap_count: 12, confirmed_build_week: 8 });
    expect(result.strikeCrew).toEqual({ strike_crew_count: 5 });
    expect(result.unsureDateCount).toBe(2);
    expect(result.dailyHeadcount[0]).toMatchObject({ date_value: "2026-08-30", total_present: 10, gluten_free: 3 });
    expect(result.rvAmperage[0]).toMatchObject({ amperage: "30", rv_count: 2, total_length_ft: 40 });
    expect(result.shelterTypes[0]).toMatchObject({ shelter_type: "rv", shelter_count: 2, current_occupants: 3 });
    expect(result.tshirtSizes[0]).toMatchObject({ size: "M", count: 5 });
  });

  it("follows the headcount cursor", async () => {
    const headcount = vi
      .fn()
      .mockResolvedValueOnce({ data: [API_HEADCOUNT], nextCursor: "next" })
      .mockResolvedValueOnce({ data: [{ ...API_HEADCOUNT, dateValue: "2026-08-31" }], nextCursor: null });
    const domain = buildLogisticsDomain(
      fakeClient({
        summary: () => Promise.resolve(API_SUMMARY),
        headcount,
        breakdowns: () => Promise.resolve(API_BREAKDOWNS),
      }),
      "playaos",
    );

    const result = await domain.getDashboard({ year: 2026 });

    expect(result.dailyHeadcount.map((r) => r.date_value)).toEqual(["2026-08-30", "2026-08-31"]);
    expect(headcount).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: "next" }));
  });
});

describe("logistics domain — legacy backend", () => {
  it("combines the page's Supabase reads", async () => {
    const from = vi.fn((table: string) => {
      if (table === "daily_headcount") {
        return { select: vi.fn(() => ({ order: vi.fn(() => Promise.resolve({ data: [API_HEADCOUNT] })) })) };
      }
      if (table === "rv_amperage_totals") {
        return { select: vi.fn(() => Promise.resolve({ data: API_BREAKDOWNS.rvAmperage })) };
      }
      if (table === "shelter_type_distribution") {
        return { select: vi.fn(() => Promise.resolve({ data: API_BREAKDOWNS.shelterTypes })) };
      }
      if (table === "build_week_headcount") {
        return {
          select: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: { sap_count: 12, confirmed_build_week: 8 } })),
          })),
        };
      }
      if (table === "strike_crew_headcount") {
        return {
          select: vi.fn(() => ({ single: vi.fn(() => Promise.resolve({ data: { strike_crew_count: 5 } })) })),
        };
      }
      return { select: vi.fn(() => Promise.resolve({ data: API_BREAKDOWNS.tshirtSizes })) };
    });
    mockedCreateServiceClient.mockReturnValue({ from } as never);
    const domain = buildLogisticsDomain(() => ({}) as PlayaOSClient, "legacy");

    const result = await domain.getDashboard({ year: 2026 });

    expect(result.buildWeek).toEqual({ sap_count: 12, confirmed_build_week: 8 });
    expect(result.strikeCrew).toEqual({ strike_crew_count: 5 });
    expect(result.unsureDateCount).toBe(2);
    expect(result.tshirtSizes).toEqual(API_BREAKDOWNS.tshirtSizes);
  });
});
