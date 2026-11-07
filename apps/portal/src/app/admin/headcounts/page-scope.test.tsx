import type { ReactNode } from "react";

import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockSelect: vi.fn(),
  mockGetScope: vi.fn(),
  mockDaily: vi.fn(),
  mockBuild: vi.fn(),
  mockStrike: vi.fn(),
  mockTshirts: vi.fn(),
  mockPhaseBounds: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ title, children, actions }: { title?: string; children?: ReactNode; actions?: ReactNode }) => (
    <section aria-label={title}>
      {actions}
      {children}
    </section>
  ),
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: () => null }));
vi.mock("@playa-os/db", () => ({
  getEventBuildWeekHeadcount: h.mockBuild,
  getEventDailyHeadcount: h.mockDaily,
  getEventStrikeCrewHeadcount: h.mockStrike,
  getEventTshirtSizeTotals: h.mockTshirts,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.mockSelect } }));
vi.mock("@playa-os/portal-data/queries/event-phase", () => ({ getEventPhaseBounds: h.mockPhaseBounds }));
vi.mock("./meals-section", () => ({
  MealsSection: ({ days }: { days: Array<{ dateValue: string | null }> }) => (
    <div data-testid="meals">{days.map((d) => d.dateValue).join(",")}</div>
  ),
}));

const { default: HeadcountsPage } = await import("./page");
const { default: TshirtHeadcountPage } = await import("./tshirts/page");

const EVENT_SCOPE = {
  kind: "event",
  year: 2026,
  event: { id: "event-a", name: "Main Burn", startDate: "2026-08-30", endDate: "2026-09-01" },
};

function day(dateValue: string, totalPresent: number) {
  return { dateValue, totalPresent, vegans: 0, vegetarians: 0, glutenFree: 0, dairyFree: 0, nutAllergies: 0 };
}

const SIZES_ALPHABETICAL = [
  { size: "2XL", count: 1 },
  { size: "L", count: 4 },
  { size: "M", count: 5 },
  { size: "Not specified", count: 2 },
  { size: "S", count: 3 },
  { size: "XS", count: 1 },
];

describe("headcount hub and t-shirts on the event scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.mockGetScope.mockResolvedValue(EVENT_SCOPE);
    h.mockDaily.mockResolvedValue([
      day("2026-08-25", 3),
      day("2026-08-30", 10),
      day("2026-08-31", 12),
      day("2026-09-01", 9),
      day("2026-09-03", 2),
    ]);
    h.mockBuild.mockResolvedValue({ buildWindowCount: 7, confirmedBuildCrew: 4, hasBuildArrival: 5 });
    h.mockStrike.mockResolvedValue({ strikeCrewCount: 6 });
    h.mockTshirts.mockResolvedValue(SIZES_ALPHABETICAL);
  });

  it("reads the selected event's projections and never the legacy year views", async () => {
    render(await HeadcountsPage());

    for (const helper of [h.mockDaily, h.mockBuild, h.mockStrike, h.mockTshirts]) {
      expect(helper).toHaveBeenCalledWith("org-1", "event-a");
    }
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(h.mockPhaseBounds).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Headcounts Main Burn");
    expect(screen.getByTestId("meals").textContent).toBe("2026-08-25,2026-08-30,2026-08-31,2026-09-01,2026-09-03");
  });

  it("bounds event week by the event's own dates and keeps the event on drill-down links", async () => {
    render(await HeadcountsPage());

    const eventWeek = within(screen.getByRole("region", { name: "Event Week" }));
    const dayLinks = eventWeek.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(dayLinks).toEqual([
      "/admin/headcounts/2026-08-30?eventId=event-a",
      "/admin/headcounts/2026-08-30?eventId=event-a",
      "/admin/headcounts/2026-08-31?eventId=event-a",
      "/admin/headcounts/2026-08-31?eventId=event-a",
      "/admin/headcounts/2026-09-01?eventId=event-a",
      "/admin/headcounts/2026-09-01?eventId=event-a",
    ]);
    expect(eventWeek.getByText(/^12 on/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "View details" }).getAttribute("href")).toBe(
      "/admin/headcounts/tshirts?eventId=event-a",
    );
  });

  it("shows the event build-window, strike and size-ordered t-shirt tiles", async () => {
    render(await HeadcountsPage());

    const build = screen.getByRole("region", { name: "Build Week" }).textContent;
    expect(build).toContain("SAP count7");
    expect(build).toContain("Confirmed build week4");
    expect(build).toContain("With build arrival date5");
    expect(screen.getByRole("region", { name: "Strike" }).textContent).toContain("6");
    const tiles = screen.getByRole("region", { name: "T-Shirts" }).textContent;
    expect(tiles).toContain("Total shirts16");
    // Top three by size rank, not alphabetically ("2XL" first) as the event view returns them.
    expect(tiles).toMatch(/XS1S3M5$/);
  });

  it("renders the t-shirt table in size order for the event and links back to the same event", async () => {
    render(await TshirtHeadcountPage());

    expect(h.mockTshirts).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.mockSelect).not.toHaveBeenCalled();
    const sizes = screen
      .getAllByRole("row")
      .slice(1, -1)
      .map((row) => row.querySelector("td")?.textContent);
    expect(sizes).toEqual(["XS", "S", "M", "L", "2XL", "Not specified"]);
    expect(screen.getByRole("link", { name: /Headcounts/ }).getAttribute("href")).toBe(
      "/admin/headcounts?eventId=event-a",
    );
  });

  it("keeps the legacy year views on the annual path, bounded by the scope's year", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2025 });
    h.mockPhaseBounds.mockResolvedValue({ start: "2025-08-24", end: "2025-09-01" });
    const query = Promise.resolve([]) as Promise<never[]> & Record<string, unknown>;
    Object.assign(query, {
      from: vi.fn(() => query),
      where: vi.fn(() => query),
      orderBy: vi.fn().mockResolvedValue([]),
    });
    h.mockSelect.mockReturnValue(query);

    render(await HeadcountsPage());

    expect(h.mockPhaseBounds).toHaveBeenCalledWith("org-1", 2025);
    expect(h.mockDaily).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Headcounts 2025");
    expect(screen.getByRole("link", { name: "View details" }).getAttribute("href")).toBe("/admin/headcounts/tshirts");
  });
});
