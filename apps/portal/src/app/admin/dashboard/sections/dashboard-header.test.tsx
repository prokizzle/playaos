// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const { mockRequireOrgContext, mockGetCampSettingsMap, mockGetOrgName, mockProfilesFindFirst, mockCampYearsFindFirst } =
  vi.hoisted(() => ({
    mockRequireOrgContext: vi.fn(),
    mockGetCampSettingsMap: vi.fn(),
    mockGetOrgName: vi.fn(),
    mockProfilesFindFirst: vi.fn(),
    mockCampYearsFindFirst: vi.fn(),
  }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/portal-data/config/org-branding", () => ({
  getOrgName: mockGetOrgName,
}));

vi.mock("@/app/member/dashboard/queries/camp-settings", () => ({
  getCampSettingsMap: mockGetCampSettingsMap,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: mockProfilesFindFirst },
      campYears: { findFirst: mockCampYearsFindFirst },
    },
  },
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: React.ReactNode }) => <button type="button">{children}</button>,
  PageHeader: ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <header>
      <h1>{title}</h1>
      {subtitle ? <p>{subtitle}</p> : null}
    </header>
  ),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import { DashboardHeader } from "./dashboard-header";

describe("DashboardHeader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    mockProfilesFindFirst.mockResolvedValue({ firstName: "Nick" });
    mockGetCampSettingsMap.mockResolvedValue({ timezone: "America/Los_Angeles" });
    mockGetOrgName.mockResolvedValue("Dusty Camp");
    mockCampYearsFindFirst.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("includes the org-scoped camp name from getOrgName in the subtitle", async () => {
    render(await DashboardHeader({ scope: { kind: "annual", year: 2026 } }));

    expect(mockGetOrgName).toHaveBeenCalledWith("org-1");
    expect(screen.getByText(/Hi, Nick · Dusty Camp$/)).toBeInTheDocument();
  });

  it("counts days to the selected event's start in the event's time zone, not the camp year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 22:00 on 2026-08-20 in Los Angeles; already the 21st in UTC.
    vi.setSystemTime(new Date("2026-08-21T05:00:00Z"));
    const scope = eventScopeFixture({ id: "event-a", startDate: "2026-08-23", timezone: "America/Los_Angeles" });

    render(await DashboardHeader({ scope }));

    expect(screen.getByText("Hi, Nick · 3 days to gate · Dusty Camp")).toBeInTheDocument();
    expect(mockCampYearsFindFirst).not.toHaveBeenCalled();
  });

  it("shows no countdown for an undated event or when no scope can render", async () => {
    render(await DashboardHeader({ scope: eventScopeFixture({ id: "event-a" }) }));
    expect(screen.getByText("Hi, Nick · Dusty Camp")).toBeInTheDocument();

    render(await DashboardHeader({ scope: null }));
    expect(screen.getAllByText("Hi, Nick · Dusty Camp")).toHaveLength(2);
    expect(mockCampYearsFindFirst).not.toHaveBeenCalled();
  });
});
