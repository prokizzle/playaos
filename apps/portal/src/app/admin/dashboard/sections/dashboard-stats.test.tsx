// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  andMock,
  ascMock,
  eqMock,
  getActiveCampYearMock,
  getCampSettingsMapMock,
  gteMock,
  inArrayMock,
  isNullMock,
  orMock,
  requireOrgContextMock,
  selectMock,
  sqlMock,
} = vi.hoisted(() => ({
  andMock: vi.fn((...conditions: unknown[]) => ({ op: "and", conditions })),
  ascMock: vi.fn((field: unknown) => ({ op: "asc", field })),
  eqMock: vi.fn((field: unknown, value: unknown) => ({ op: "eq", field, value })),
  getActiveCampYearMock: vi.fn(),
  getCampSettingsMapMock: vi.fn(),
  gteMock: vi.fn((field: unknown, value: unknown) => ({ op: "gte", field, value })),
  inArrayMock: vi.fn((field: unknown, values: unknown[]) => ({ op: "inArray", field, values })),
  isNullMock: vi.fn((field: unknown) => ({ op: "isNull", field })),
  orMock: vi.fn((...conditions: unknown[]) => ({ op: "or", conditions })),
  requireOrgContextMock: vi.fn(),
  selectMock: vi.fn(),
  sqlMock: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ op: "sql", strings, values })),
}));

vi.mock("drizzle-orm", () => ({
  and: andMock,
  asc: ascMock,
  eq: eqMock,
  gte: gteMock,
  inArray: inArrayMock,
  isNull: isNullMock,
  or: orMock,
  sql: sqlMock,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: selectMock,
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  applications: {
    orgId: "applications.orgId",
    status: "applications.status",
    year: "applications.year",
  },
  duesSummary: {
    orgId: "duesSummary.orgId",
    totalCollected: "duesSummary.totalCollected",
    year: "duesSummary.year",
  },
  importantDates: {
    date: "importantDates.date",
    endDate: "importantDates.endDate",
    isVisible: "importantDates.isVisible",
    orgId: "importantDates.orgId",
    title: "importantDates.title",
    year: "importantDates.year",
  },
  memberCampYears: {
    isBuildWeek: "memberCampYears.isBuildWeek",
    isStrike: "memberCampYears.isStrike",
    orgId: "memberCampYears.orgId",
    year: "memberCampYears.year",
  },
  memberDuesStatus: {
    hasPaidBaseDues: "memberDuesStatus.hasPaidBaseDues",
    orgId: "memberDuesStatus.orgId",
    year: "memberDuesStatus.year",
  },
  profiles: {
    invitedAt: "profiles.invitedAt",
    orgId: "profiles.orgId",
    role: "profiles.role",
    status: "profiles.status",
  },
  shelterAssignments: {
    orgId: "shelterAssignments.orgId",
    shelterId: "shelterAssignments.shelterId",
    status: "shelterAssignments.status",
  },
  shelters: {
    id: "shelters.id",
    orgId: "shelters.orgId",
    year: "shelters.year",
  },
  shifts: {
    orgId: "shifts.orgId",
    shiftDate: "shifts.shiftDate",
    year: "shifts.year",
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: requireOrgContextMock,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: getActiveCampYearMock,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@/app/member/dashboard/queries/camp-settings", () => ({
  getCampSettingsMap: getCampSettingsMapMock,
}));

vi.mock("@/components/dashboard/dashboard-hub", () => ({
  DashboardHub: ({ stats }: { stats: Record<string, unknown> }) => (
    <section aria-label="dashboard stats">
      <div data-testid="total-headcount">{stats.totalHeadcount}</div>
      <div data-testid="pending-applications">{stats.pendingApplications}</div>
      <div data-testid="total-collected">{stats.totalCollected}</div>
      <div data-testid="upcoming-shifts">{stats.upcomingShifts}</div>
      <div data-testid="available-shelters">{stats.availableShelters}</div>
      <div data-testid="build-week">{stats.confirmedBuildWeek}</div>
      <div data-testid="strike-crew">{stats.strikeCrewCount}</div>
      <div data-testid="important-dates-count">{stats.nextUpCount}</div>
      <div data-testid="important-dates-title">{stats.nextUpTitle}</div>
    </section>
  ),
}));

import { DashboardStats } from "./dashboard-stats";

type QueryResult = unknown[];

interface MockQuery extends Promise<QueryResult> {
  from: ReturnType<typeof vi.fn>;
  innerJoin: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
}

function makeQuery(result: QueryResult): MockQuery {
  const query = Promise.resolve(result) as MockQuery;

  query.from = vi.fn().mockReturnValue(query);
  query.innerJoin = vi.fn().mockReturnValue(query);
  query.orderBy = vi.fn().mockResolvedValue(result);
  query.where = vi.fn().mockReturnValue(query);

  return query;
}

describe("DashboardStats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-25T05:00:00Z"));

    requireOrgContextMock.mockResolvedValue({ orgId: "org-1" });
    getActiveCampYearMock.mockResolvedValue(2027);
    getCampSettingsMapMock.mockResolvedValue({ timezone: "America/Los_Angeles" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses the active camp year and camp-local today when loading hub stats", async () => {
    const queryResults: QueryResult[] = [
      [{ count: 5 }],
      [{ count: 2 }],
      [{ count: 3 }],
      [{ totalCollected: "1000" }, { totalCollected: 250.5 }],
      [{ count: 4 }],
      [{ count: 6 }],
      [{ count: 10 }],
      [{ count: 7 }],
      [{ count: 8 }],
      [{ count: 9 }],
      [{ count: 11 }],
      [
        { title: "Past packing deadline", date: "2026-08-01", endDate: "2026-08-23" },
        { title: "Gate opens", date: "2026-08-24", endDate: null },
        { title: "Strike begins", date: "2026-09-01", endDate: null },
      ],
    ];

    selectMock.mockImplementation(() => {
      const result = queryResults.shift();
      if (!result) throw new Error("Unexpected query");
      return makeQuery(result);
    });

    render(await DashboardStats());

    expect(requireOrgContextMock).toHaveBeenCalledTimes(1);
    expect(getActiveCampYearMock).toHaveBeenCalledWith("org-1");
    expect(getCampSettingsMapMock).toHaveBeenCalledWith("org-1");

    expect(eqMock).toHaveBeenCalledWith("applications.year", 2027);
    expect(eqMock).toHaveBeenCalledWith("duesSummary.year", 2027);
    expect(eqMock).toHaveBeenCalledWith("memberDuesStatus.year", 2027);
    expect(eqMock).toHaveBeenCalledWith("shifts.year", 2027);
    expect(eqMock).toHaveBeenCalledWith("shelters.year", 2027);
    expect(eqMock).toHaveBeenCalledWith("memberCampYears.year", 2027);
    expect(eqMock).toHaveBeenCalledWith("importantDates.year", 2027);
    expect(gteMock).toHaveBeenCalledWith("shifts.shiftDate", "2026-08-24");

    expect(screen.getByTestId("total-headcount")).toHaveTextContent("7");
    expect(screen.getByTestId("pending-applications")).toHaveTextContent("3");
    expect(screen.getByTestId("total-collected")).toHaveTextContent("1250.5");
    expect(screen.getByTestId("upcoming-shifts")).toHaveTextContent("6");
    expect(screen.getByTestId("available-shelters")).toHaveTextContent("3");
    expect(screen.getByTestId("build-week")).toHaveTextContent("9");
    expect(screen.getByTestId("strike-crew")).toHaveTextContent("11");
    expect(screen.getByTestId("important-dates-count")).toHaveTextContent("2");
    expect(screen.getByTestId("important-dates-title")).toHaveTextContent("Gate opens");
  });
});
