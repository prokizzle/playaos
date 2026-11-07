import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockSelect: vi.fn(),
  mockGetScope: vi.fn(),
  mockRoster: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: ({ scope }: { scope: { kind: string } }) => <p>{`unavailable ${scope.kind}`}</p>,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.mockSelect } }));
vi.mock("@playa-os/portal-data/queries/event-logistics", () => ({ listHeadcountEventRoster: h.mockRoster }));

// Spy on the real `eq` so the exact (column, value) pairs a query composed with can be
// asserted by referential column equality, instead of string-matching the built SQL.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return { ...actual, eq: vi.fn(actual.eq) };
});

const { memberCampYears } = await import("@playa-os/db/schema");
const { eq } = await import("drizzle-orm");
const { default: ArrivalsHeadcountPage } = await import("./page");

function makeQuery(result: unknown[]) {
  const query = Promise.resolve(result) as Promise<unknown[]> & {
    from: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
  };
  query.from = vi.fn().mockReturnValue(query);
  query.where = vi.fn().mockReturnValue(query);
  return query;
}

function rosterRow(
  id: string,
  arrivalDate: string | null,
  departureDate: string | null,
  buildArrivalDate: string | null,
) {
  return {
    id,
    name: id,
    arrivalDate,
    departureDate,
    buildArrivalDate,
    isBuildCrew: null,
    isStrikeCrew: null,
    dietaryRestrictions: null,
  };
}

describe("ArrivalsHeadcountPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.mockSelect.mockImplementation(() => makeQuery([]));
  });

  it("scopes the annual camp-year query to attending members in the scope's year", async () => {
    await ArrivalsHeadcountPage();

    expect(vi.mocked(eq)).toHaveBeenCalledWith(memberCampYears.attendanceResponse, "attending");
    expect(vi.mocked(eq)).toHaveBeenCalledWith(memberCampYears.year, 2026);
    expect(h.mockRoster).not.toHaveBeenCalled();
  });

  it("distributes the selected event's attendees and keeps the event on drill-down links", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event", year: 2026, event: { id: "event-a", name: "Main Burn" } });
    h.mockRoster.mockResolvedValue([
      rosterRow("u-1", "2026-08-30", "2026-09-02", "2026-08-25"),
      rosterRow("u-2", "2026-08-30", null, null),
      rosterRow("u-3", null, "2026-09-07", null),
    ]);

    render(await ArrivalsHeadcountPage());

    expect(h.mockRoster).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(screen.getByText(/When 3 confirmed members are arriving and leaving · Main Burn/)).toBeTruthy();
    const arrivalLinks = screen
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"))
      .filter((href) => href?.startsWith("/admin/headcounts/"));
    expect(arrivalLinks).toEqual(["/admin/headcounts/2026-08-30?eventId=event-a"]);
    expect(screen.getByRole("link", { name: /Headcounts/ }).getAttribute("href")).toBe(
      "/admin/headcounts?eventId=event-a",
    );
    expect(screen.getByText("Total (build week)").nextElementSibling?.textContent).toBe("1");
  });

  it("shows the event-required notice and reads nothing", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    render(await ArrivalsHeadcountPage());

    expect(screen.getByText("unavailable event_required")).toBeTruthy();
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(h.mockRoster).not.toHaveBeenCalled();
  });
});
