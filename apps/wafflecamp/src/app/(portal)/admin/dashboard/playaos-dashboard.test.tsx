import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/lib/playaos/admin-dashboard", () => ({ getPlayaosAdminDashboard: load }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/components/page-header", () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import { PlayaosDashboard } from "./playaos-dashboard";

describe("PlayaOS-backed Waffles dashboard", () => {
  beforeEach(() => {
    load.mockReset();
  });

  it("renders the rollup with local task links", async () => {
    load.mockResolvedValue({
      campName: "Waffles & House",
      metrics: {
        year: 2027,
        totalHeadcount: 42,
        memberCount: 40,
        adminCount: 2,
        pendingApplications: 3,
        totalCollected: 1200,
        unpaidMembers: 4,
        upcomingShifts: 5,
        availableShelters: 6,
        openInvites: 7,
        confirmedBuildWeek: 8,
        strikeCrewCount: 9,
        nextUpCount: 2,
        nextUpTitle: "Camp meeting",
      },
    });
    render(await PlayaosDashboard());
    expect(screen.getByRole("heading", { name: "Admin Dashboard" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Campmates/ }).getAttribute("href")).toBe("/admin/members");
    expect(screen.getByText("Next: Camp meeting")).toBeTruthy();
  });

  it("shows a reload action when the API fails", async () => {
    load.mockRejectedValue(new Error("API unavailable"));
    render(await PlayaosDashboard());
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Reload dashboard" })).toBeTruthy();
    expect(screen.queryByText("Campmates")).toBeNull();
  });
});
