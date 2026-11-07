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
// Spy on the real `eq` so the annual year filter can be asserted by column identity.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return { ...actual, eq: vi.fn(actual.eq) };
});

const { memberCampYears } = await import("@playa-os/db/schema");
const { eq } = await import("drizzle-orm");
const { default: DietaryHeadcountPage } = await import("./page");

function rosterRow(id: string, name: string, dietaryRestrictions: string[] | null) {
  return {
    id,
    name,
    dietaryRestrictions,
    arrivalDate: null,
    departureDate: null,
    buildArrivalDate: null,
    isBuildCrew: null,
    isStrikeCrew: null,
  };
}

function makeQuery(result: unknown[]) {
  const query = Promise.resolve(result) as Promise<unknown[]> & Record<string, ReturnType<typeof vi.fn>>;
  query.from = vi.fn().mockReturnValue(query);
  query.where = vi.fn().mockReturnValue(query);
  query.orderBy = vi.fn().mockResolvedValue(result);
  return query;
}

describe("DietaryHeadcountPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.mockSelect.mockImplementation(() => makeQuery([]));
  });

  it("counts the selected event's attendees with their coalesced dietary answers", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event", year: 2026, event: { id: "event-a", name: "Main Burn" } });
    h.mockRoster.mockResolvedValue([
      rosterRow("u-1", "Ada", ["vegan", "gluten-free"]),
      rosterRow("u-2", "Bo", ["none"]),
      rosterRow("u-3", "Cy", ["vegan"]),
    ]);

    render(await DietaryHeadcountPage());

    expect(h.mockRoster).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(screen.getByText(/Restriction breakdown for 3 confirmed attending members · Main Burn/)).toBeTruthy();
    const vegan = screen.getAllByRole("row").find((row) => row.textContent?.startsWith("Vegan"));
    expect(vegan?.textContent).toContain("2");
    expect(screen.getByRole("link", { name: /Headcounts/ }).getAttribute("href")).toBe(
      "/admin/headcounts?eventId=event-a",
    );
  });

  it("reads the annual cohort by the scope's year, never the server clock", async () => {
    vi.useFakeTimers({ now: new Date("2031-01-15T12:00:00Z") });
    try {
      h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

      render(await DietaryHeadcountPage());

      expect(vi.mocked(eq)).toHaveBeenCalledWith(memberCampYears.year, 2026);
      expect(vi.mocked(eq)).not.toHaveBeenCalledWith(memberCampYears.year, 2031);
      expect(h.mockRoster).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the event-required notice and reads nothing", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    render(await DietaryHeadcountPage());

    expect(screen.getByText("unavailable event_required")).toBeTruthy();
    expect(h.mockRoster).not.toHaveBeenCalled();
    expect(h.mockSelect).not.toHaveBeenCalled();
  });
});
