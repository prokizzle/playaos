import type {
  CampYearWithCounts as ApiCampYear,
  BookkeepingExportPreview as ApiExportPreview,
  PlayaOSClient,
} from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceClient } from "@/lib/supabase/server";

import { buildBookkeepingDomain } from "./bookkeeping";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createServiceClient: vi.fn() }));
const legacyWrites = vi.hoisted(() => ({
  closeYear: vi.fn(),
  startPlanningNextYear: vi.fn(),
  saveLessonsLearned: vi.fn(),
}));
vi.mock("./bookkeeping-legacy-writes", () => legacyWrites);

const mockedCreateServiceClient = vi.mocked(createServiceClient);

const API_YEAR: ApiCampYear = {
  year: 2026,
  status: "active",
  startedAt: "2026-01-01T00:00:00.000Z",
  finalizedAt: null,
  rolledFromYear: 2025,
  lessonsLearned: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  orgId: "org-1",
  memberCount: 42,
  dateCount: 7,
};

const API_PREVIEW: ApiExportPreview = {
  year: 2026,
  eventId: null,
  memberCount: 42,
  menuCount: 5,
  shelterCount: 9,
};

function fakeClient(client: {
  years?: () => Promise<ApiCampYear[]>;
  exportPreview?: () => Promise<ApiExportPreview>;
}): () => PlayaOSClient {
  return () => ({ bookkeeping: client }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("bookkeeping domain — playaos backend (PLA-1345)", () => {
  it("maps camp years to the legacy snake_case shape with counts", async () => {
    const domain = buildBookkeepingDomain(fakeClient({ years: () => Promise.resolve([API_YEAR]) }), "playaos");

    const rows = await domain.listYears();

    expect(rows[0]).toMatchObject({
      year: 2026,
      status: "active",
      started_at: "2026-01-01T00:00:00.000Z",
      rolled_from_year: 2025,
      memberCount: 42,
      dateCount: 7,
    });
  });

  it("returns the export preview (optionally pinned to a year)", async () => {
    const exportPreview = vi.fn().mockResolvedValue(API_PREVIEW);
    const domain = buildBookkeepingDomain(fakeClient({ exportPreview }), "playaos");

    await expect(domain.getExportPreview()).resolves.toEqual(API_PREVIEW);
    await domain.getExportPreview({ year: 2025 });
    expect(exportPreview).toHaveBeenNthCalledWith(1, undefined);
    expect(exportPreview).toHaveBeenNthCalledWith(2, { year: 2025 });
  });
});

describe("bookkeeping domain — legacy backend", () => {
  function serviceFrom(table: string) {
    if (table === "camp_years") {
      return {
        select: vi.fn(() => ({
          order: vi.fn(() =>
            Promise.resolve({
              data: [
                {
                  year: 2026,
                  status: "active",
                  started_at: null,
                  finalized_at: null,
                  rolled_from_year: null,
                  lessons_learned: null,
                },
              ],
            }),
          ),
        })),
      };
    }
    if (table === "member_camp_years") {
      return { select: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ count: 42, error: null })) })) };
    }
    if (table === "important_dates") {
      return { select: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ count: 7, error: null })) })) };
    }
    if (table === "menu_items") {
      return { select: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ count: 5, error: null })) })) };
    }
    // shelters
    return { select: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ count: 9, error: null })) })) };
  }

  it("reads camp years with counts through Supabase", async () => {
    mockedCreateServiceClient.mockReturnValue({ from: vi.fn(serviceFrom) } as never);
    const domain = buildBookkeepingDomain(() => ({}) as PlayaOSClient, "legacy");

    const rows = await domain.listYears();

    expect(rows[0]).toMatchObject({ year: 2026, status: "active", memberCount: 42, dateCount: 7 });
  });

  it("resolves the operational year for the export preview", async () => {
    mockedCreateServiceClient.mockReturnValue({ from: vi.fn(serviceFrom) } as never);
    const domain = buildBookkeepingDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.getExportPreview()).resolves.toEqual({
      year: 2026,
      memberCount: 42,
      menuCount: 5,
      shelterCount: 9,
    });
  });
});

describe("bookkeeping domain — adminOperation result (playa-0i3qp.11.5.6)", () => {
  it("passes the API's year and event outcome through on the playaos backend", async () => {
    const outcome = {
      success: true as const,
      year: 2027,
      event: { eventId: null, link: "ambiguous" as const, publication: null, blocker: "camp_year_event_ambiguous" },
    };
    const adminOperation = vi.fn().mockResolvedValue(outcome);
    const domain = buildBookkeepingDomain(
      () => ({ bookkeeping: { adminOperation } }) as unknown as PlayaOSClient,
      "playaos",
    );

    await expect(domain.adminOperation({ action: "rollover", year: 2026 })).resolves.toEqual(outcome);
  });

  it("reports the changed year with no main event on the legacy backend", async () => {
    legacyWrites.closeYear.mockResolvedValue({ success: true, data: undefined });
    legacyWrites.startPlanningNextYear.mockResolvedValue({ success: true, data: undefined });
    const domain = buildBookkeepingDomain(fakeClient({}), "legacy");

    await expect(domain.adminOperation({ action: "close", year: 2026 })).resolves.toEqual({
      success: true,
      year: 2026,
      event: null,
    });
    await expect(domain.adminOperation({ action: "rollover", year: 2026 })).resolves.toEqual({
      success: true,
      year: 2027,
      event: null,
    });
  });

  it("treats a resync as a no-op on the legacy backend, which has no event links", async () => {
    legacyWrites.closeYear.mockReset();
    legacyWrites.startPlanningNextYear.mockReset();
    const domain = buildBookkeepingDomain(fakeClient({}), "legacy");

    await expect(domain.adminOperation({ action: "resync", year: 2026 })).resolves.toEqual({
      success: true,
      year: 2026,
      event: null,
    });
    expect(legacyWrites.closeYear).not.toHaveBeenCalled();
    expect(legacyWrites.startPlanningNextYear).not.toHaveBeenCalled();
  });
});
