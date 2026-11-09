import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

import { DashboardHub, type DashboardHubStats } from "./dashboard-hub";

const STATS: DashboardHubStats = {
  totalHeadcount: 42,
  memberCount: 38,
  adminCount: 4,
  attending: null,
  pendingApplications: 7,
  totalCollected: 12500,
  unpaidMembers: 9,
  upcomingShifts: 5,
  availableShelters: 3,
  openInvites: 6,
  confirmedBuildWeek: 11,
  strikeCrewCount: 8,
  nextUpCount: 2,
  nextUpTitle: "Gate opens",
};

function linkByLabel(label: string): HTMLAnchorElement {
  // The whole tile is a link; its accessible name starts with the tile label.
  return screen.getByRole("link", { name: new RegExp(`^${label}`) }) as HTMLAnchorElement;
}

describe("DashboardHub", () => {
  it("renders every headline metric as a tile (no-regression guard)", () => {
    render(<DashboardHub stats={STATS} />);

    // Members tile + its members·admins sub
    expect(screen.getByText("Members")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("38 members · 4 admins")).toBeInTheDocument();
    // Applications
    expect(screen.getByText("Applications")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    // Dues collected — formatted with k suffix + unpaid sub
    expect(screen.getByText("Dues collected (all payers)")).toBeInTheDocument();
    expect(screen.getByText("$12.5k")).toBeInTheDocument();
    expect(screen.getByText("9 members unpaid")).toBeInTheDocument();
    // Shifts / Shelters / Uninvited
    expect(screen.getByText("Shifts")).toBeInTheDocument();
    expect(screen.getByText("Shelters")).toBeInTheDocument();
    expect(screen.getByText("Uninvited")).toBeInTheDocument();
    expect(screen.getByText("not yet invited")).toBeInTheDocument();
    // Build week / Strike crew (PLA-781 new tiles)
    expect(screen.getByText("Build week")).toBeInTheDocument();
    expect(screen.getByText("11")).toBeInTheDocument();
    expect(screen.getByText("Strike crew")).toBeInTheDocument();
    expect(screen.getByText("8")).toBeInTheDocument();
    // Important dates — count + soonest title
    expect(screen.getByText("Important dates")).toBeInTheDocument();
    expect(screen.getByText("next: Gate opens")).toBeInTheDocument();
  });

  it("makes every tile a drill-down link to the correct route", () => {
    render(<DashboardHub stats={STATS} />);

    expect(linkByLabel("Members")).toHaveAttribute("href", "/admin/members");
    expect(linkByLabel("Applications")).toHaveAttribute("href", "/admin/applications");
    expect(linkByLabel("Dues collected")).toHaveAttribute("href", "/admin/dues");
    expect(linkByLabel("Shifts")).toHaveAttribute("href", "/admin/shifts");
    expect(linkByLabel("Shelters")).toHaveAttribute("href", "/admin/shelters");
    expect(linkByLabel("Uninvited")).toHaveAttribute("href", "/admin/members");
    expect(linkByLabel("Build week")).toHaveAttribute("href", "/admin/roster/build-week");
    expect(linkByLabel("Strike crew")).toHaveAttribute("href", "/admin/roster/strike-crew");
    expect(linkByLabel("Important dates")).toHaveAttribute("href", "/admin/important-dates");
  });

  it("renders exactly 9 tiles (catches an accidental metric drop)", () => {
    render(<DashboardHub stats={STATS} />);
    expect(screen.getAllByRole("link")).toHaveLength(9);
  });

  it("staggers tile entrance and lifts interactive tiles on hover", () => {
    const { container } = render(<DashboardHub stats={STATS} />);
    expect(container.firstElementChild).toHaveClass("stagger-container");
    const firstTile = screen.getAllByRole("link")[0];
    expect(firstTile).toHaveClass("stagger-item");
    expect(firstTile.className).toContain("hover:-translate-y-0.5");
  });

  it("labels the headcount as the selected event's attending participants, with the org-wide count beside it", () => {
    render(<DashboardHub stats={{ ...STATS, attending: { count: 17, eventName: "Burn 2027" } }} />);

    expect(screen.getByText("Attending Burn 2027")).toBeInTheDocument();
    expect(screen.getByText("17")).toBeInTheDocument();
    expect(screen.getByText("Org-wide: 38 members · 4 admins")).toBeInTheDocument();
    expect(screen.queryByText("Members")).not.toBeInTheDocument();
    expect(linkByLabel("Attending Burn 2027")).toHaveAttribute("href", "/admin/members");
    expect(screen.getAllByRole("link")).toHaveLength(9);
  });

  it("shows 'none upcoming' when there is no next-up date", () => {
    render(<DashboardHub stats={{ ...STATS, nextUpCount: 0, nextUpTitle: null }} />);
    expect(screen.getByText("none upcoming")).toBeInTheDocument();
  });

  it("formats sub-1000 dues without the k suffix", () => {
    render(<DashboardHub stats={{ ...STATS, totalCollected: 850 }} />);
    expect(screen.getByText("$850")).toBeInTheDocument();
  });

  it("renders $0 rather than $NaN/$-… for a corrupt dues total", () => {
    render(<DashboardHub stats={{ ...STATS, totalCollected: Number.NaN }} />);
    expect(screen.getByText("$0")).toBeInTheDocument();
  });
});
