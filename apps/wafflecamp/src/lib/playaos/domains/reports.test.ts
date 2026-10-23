import type {
  BuildStrikeReportRow as ApiBuildStrike,
  MemberDuesStatus as ApiDues,
  DailyHeadcount as ApiHeadcount,
  PlayaOSClient,
} from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient, createServiceClient } from "@/lib/supabase/server";

import { buildReportsDomain } from "./reports";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createServiceClient: vi.fn() }));

const mockedCreateClient = vi.mocked(createClient);
const mockedCreateServiceClient = vi.mocked(createServiceClient);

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

const API_DUES: ApiDues = {
  userId: "u1",
  name: "Ada",
  email: "ada@example.com",
  memberStatus: "active",
  year: 2026,
  hasPaidBaseDues: true,
  hasPaidRvDues: false,
  rvType: null,
  totalPaid: "100",
  totalDonations: "0",
  ownsRvShelter: false,
  rvAmperage: null,
  attendanceResponse: "attending",
  hasLoggedIn: true,
};

const API_BUILD_STRIKE: ApiBuildStrike = {
  userId: "u1",
  name: "Ada",
  email: null,
  isBuildWeek: true,
  isStrike: null,
  buildArrivalDate: "2026-08-24",
  departureDate: null,
  appBuildArrival: "2026-08-24",
  appBuildSkills: "Carpentry",
  appStrikeDeparture: null,
  appStrikeHelp: null,
};

function fakeClient(client: {
  headcount: () => Promise<{ data: ApiHeadcount[]; nextCursor: string | null }>;
  duesStatus: () => Promise<ApiDues[]>;
  buildStrike: () => Promise<ApiBuildStrike[]>;
}): () => PlayaOSClient {
  return () =>
    ({
      logistics: { headcount: client.headcount },
      admin: { dues: { status: client.duesStatus } },
      reports: { buildStrike: client.buildStrike },
    }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("reports domain — playaos backend (PLA-1343)", () => {
  it("maps meal headcount, engagement and build/strike rows", async () => {
    const domain = buildReportsDomain(
      fakeClient({
        headcount: () => Promise.resolve({ data: [API_HEADCOUNT], nextCursor: null }),
        duesStatus: () => Promise.resolve([API_DUES]),
        buildStrike: () => Promise.resolve([API_BUILD_STRIKE]),
      }),
      "playaos",
    );

    const headcount = await domain.listMealHeadcount();
    expect(headcount[0]).toMatchObject({ date_value: "2026-08-30", total_present: 10, gluten_free: 3 });

    const engagement = await domain.getEngagement();
    expect(engagement[0]).toMatchObject({ user_id: "u1", has_logged_in: true, has_paid_base_dues: true });

    const buildStrike = await domain.getBuildStrike({ year: 2026 });
    expect(buildStrike[0]).toMatchObject({
      name: "Ada",
      email: "—",
      is_build_week: true,
      app_build_skills: "Carpentry",
    });
  });

  it("follows the headcount cursor", async () => {
    const headcount = vi
      .fn()
      .mockResolvedValueOnce({ data: [API_HEADCOUNT], nextCursor: "next" })
      .mockResolvedValueOnce({ data: [{ ...API_HEADCOUNT, dateValue: "2026-08-31" }], nextCursor: null });
    const domain = buildReportsDomain(
      fakeClient({
        headcount,
        duesStatus: () => Promise.resolve([]),
        buildStrike: () => Promise.resolve([]),
      }),
      "playaos",
    );

    const rows = await domain.listMealHeadcount();

    expect(rows.map((r) => r.date_value)).toEqual(["2026-08-30", "2026-08-31"]);
    expect(headcount).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: "next" }));
  });
});

describe("reports domain — legacy backend", () => {
  function serviceFrom(table: string) {
    if (table === "daily_headcount") {
      return { select: vi.fn(() => ({ order: vi.fn(() => Promise.resolve({ data: [API_HEADCOUNT] })) })) };
    }
    if (table === "member_camp_years") {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            or: vi.fn(() =>
              Promise.resolve({
                data: [
                  {
                    user_id: "u1",
                    is_build_week: true,
                    is_strike: null,
                    build_arrival_date: "2026-08-24",
                    departure_date: null,
                    profiles: { id: "u1", name: "Ada", email: null },
                  },
                ],
              }),
            ),
          })),
        })),
      };
    }
    // applications
    return {
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          in: vi.fn(() =>
            Promise.resolve({
              data: [
                {
                  user_id: "u1",
                  build_arrival: "2026-08-24",
                  build_skills: "Carpentry",
                  strike_departure: null,
                  strike_help: null,
                },
              ],
            }),
          ),
        })),
      })),
    };
  }

  it("reads meal headcount through Supabase", async () => {
    mockedCreateServiceClient.mockReturnValue({ from: vi.fn(serviceFrom) } as never);
    const domain = buildReportsDomain(() => ({}) as PlayaOSClient, "legacy");

    const rows = await domain.listMealHeadcount();

    expect(rows).toEqual([API_HEADCOUNT]);
  });

  it("reads engagement rows through Supabase", async () => {
    mockedCreateClient.mockResolvedValue({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          order: vi.fn(() =>
            Promise.resolve({
              data: [
                {
                  user_id: "u1",
                  name: "Ada",
                  email: "ada@example.com",
                  member_status: "active",
                  attendance_response: "attending",
                  has_logged_in: true,
                  has_paid_base_dues: true,
                },
              ],
              error: null,
            }),
          ),
        })),
      })),
    } as never);
    const domain = buildReportsDomain(() => ({}) as PlayaOSClient, "legacy");

    const rows = await domain.getEngagement();

    expect(rows[0]).toMatchObject({ user_id: "u1", has_logged_in: true });
  });

  it("merges member camp years with applications, tolerating a missing application", async () => {
    const from = vi.fn((table: string) => serviceFrom(table));
    mockedCreateServiceClient.mockReturnValue({ from } as never);
    const domain = buildReportsDomain(() => ({}) as PlayaOSClient, "legacy");

    const rows = await domain.getBuildStrike({ year: 2026 });

    expect(rows[0]).toMatchObject({ user_id: "u1", name: "Ada", email: "—", app_build_skills: "Carpentry" });
  });

  it("throws when the member camp years read fails", async () => {
    const from = vi.fn((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ or: vi.fn(() => Promise.resolve({ data: null, error: { message: "boom" } })) })),
          })),
        };
      }
      return serviceFrom(table);
    });
    mockedCreateServiceClient.mockReturnValue({ from } as never);
    const domain = buildReportsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.getBuildStrike({ year: 2026 })).rejects.toThrow("Failed to load build/strike availability");
  });
});
