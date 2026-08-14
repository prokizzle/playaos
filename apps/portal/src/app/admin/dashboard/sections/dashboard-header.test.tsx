// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireOrgContext, mockGetActiveYear, mockGetOrgName, mockProfilesFindFirst, mockCampYearsFindFirst } =
  vi.hoisted(() => ({
    mockRequireOrgContext: vi.fn(),
    mockGetActiveYear: vi.fn(),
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

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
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
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    mockGetOrgName.mockResolvedValue("Dusty Camp");
    mockCampYearsFindFirst.mockResolvedValue(null);
  });

  it("includes the org-scoped camp name from getOrgName in the subtitle", async () => {
    render(await DashboardHeader());

    expect(mockGetOrgName).toHaveBeenCalledWith("org-1");
    expect(screen.getByText(/Hi, Nick · Dusty Camp$/)).toBeInTheDocument();
  });
});
