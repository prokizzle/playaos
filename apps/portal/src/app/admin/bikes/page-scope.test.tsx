import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Admin bikes page on the request scope (ADR-132, playa-0i3qp.11.2.13). High-risk paths:
 * - event A's rentals are A's own or the legacy year A was migrated from, never event B's;
 * - the annual path binds the scope's year with `event_id is null`, never the server clock;
 * - an unrenderable scope reads no rentals at all;
 * - the interest card reads A's interest and hides members who already hold an active rental.
 */

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockSelect: vi.fn(),
  mockInventoryFindMany: vi.fn(),
  mockTypesFindMany: vi.fn(),
  mockInterestForEvent: vi.fn(),
  mockInterestForYear: vi.fn(),
  rentalRows: [] as unknown[],
  rentalWheres: [] as unknown[],
  featureLookups: [] as [string, string | null][],
  featureOrg: { preset: null, features: {} } as { preset: string | null; features: unknown },
  featureEvent: { preset: null, featureOverrides: {} } as {
    preset: string | null;
    featureOverrides: Record<string, boolean> | null;
  },
}));

// The real guard and the real preset resolution run; only the org and event rows are faked, and each
// lookup is recorded so a test can assert which event the guard checked (playa-0i3qp.11.21).
vi.mock("@playa-os/portal-data/org/event-features", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/org/event-features")>();
  return {
    ...actual,
    getEffectiveEventFeatures: vi.fn(async (orgId: string, eventId: string | null) => {
      h.featureLookups.push([orgId, eventId]);
      return actual.resolveEffectiveEventFeatures(h.featureOrg, eventId ? h.featureEvent : null);
    }),
  };
});
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: ({ scope, feature }: { scope: { kind: string }; feature: string }) => (
    <p>
      unavailable:{scope.kind}:{feature}
    </p>
  ),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: h.mockSelect,
    query: {
      bikeInventory: { findMany: h.mockInventoryFindMany },
      bikeTypes: { findMany: h.mockTypesFindMany },
    },
  },
}));
vi.mock("@playa-os/portal-data/dustjunkie/interest", () => ({
  listBikeInterestForEvent: h.mockInterestForEvent,
  listBikeInterestForYear: h.mockInterestForYear,
}));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));
vi.mock("./actions", () => ({ checkoutBike: vi.fn(), returnBike: vi.fn() }));
vi.mock("./bike-inventory-table", () => ({ BikeInventoryTable: () => null }));
vi.mock("./rental-queue", () => ({ RentalQueue: () => null }));
vi.mock("./return-bike-button", () => ({ ReturnBikeButton: () => null }));

const { default: AdminBikesPage } = await import("./page");

const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);

function rentalChain() {
  const chain = {
    from: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    where: vi.fn((condition: unknown) => {
      h.rentalWheres.push(condition);
      return chain;
    }),
    orderBy: vi.fn(() => Promise.resolve(h.rentalRows)),
  };
  return chain;
}

function renderedWhere() {
  const where = h.rentalWheres[0];
  if (!where) throw new Error("bike_rentals was never filtered");
  return new PgDialect().sqlToQuery(where as Parameters<PgDialect["sqlToQuery"]>[0]);
}

function rental(memberId: string, status: string) {
  return {
    id: `rental-${memberId}`,
    memberId,
    bikeId: null,
    typeId: null,
    status,
    depositAmount: null,
    checkedOutAt: null,
    createdAt: null,
    memberName: memberId,
    memberEmail: null,
  };
}

function interest(userId: string, wantsBikeRental: boolean | null) {
  return {
    userId,
    wantsBikeRental,
    bikeTypePreference: "ebike",
    arrivalDate: null,
    profiles: { name: `Name ${userId}`, email: `${userId}@example.com` },
  };
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireAdminContext,
    h.mockRequireOrgContext,
    h.mockGetScope,
    h.mockSelect,
    h.mockInventoryFindMany,
    h.mockTypesFindMany,
    h.mockInterestForEvent,
    h.mockInterestForYear,
  ]) {
    mock.mockReset();
  }
  h.rentalRows = [];
  h.rentalWheres.length = 0;
  h.featureLookups.length = 0;
  h.featureOrg = { preset: null, features: {} };
  h.featureEvent = { preset: null, featureOverrides: {} };
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.mockGetScope.mockResolvedValue(EVENT_A);
  h.mockSelect.mockImplementation(() => rentalChain());
  h.mockInventoryFindMany.mockResolvedValue([]);
  h.mockTypesFindMany.mockResolvedValue([]);
  h.mockInterestForEvent.mockResolvedValue([]);
  h.mockInterestForYear.mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("admin bikes page scope", () => {
  it("reads event A's rentals: its own or A's legacy camp year, carrying A and the org, never B", async () => {
    render(await AdminBikesPage());

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "admin-1", role: "admin" }, "manage");
    const { sql, params } = renderedWhere();
    expect(sql).toContain('"bike_rentals"."org_id" = $1');
    expect(sql).toMatch(/"bike_rentals"\."event_id" = \$\d+ or \("bike_rentals"\."event_id" is null and exists \(/);
    expect(sql).toMatch(/lcy\.org_id = \$\d+ and lcy\.event_id = \$\d+ and lcy\.source_year = "bike_rentals"\."year"/);
    expect(params).toEqual(expect.arrayContaining(["org-1", "event-a"]));
    expect(params.filter((p) => p === "event-a")).toHaveLength(2);
    expect(params).not.toContain("event-b");
    // The event path binds no year directly: legacy rows come only through A's provenance row.
    expect(params).not.toContain(2026);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Bike Fleet Management Main Burn");
  });

  it("binds the annual scope's year, not the clock, and only event-less rentals", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    render(await AdminBikesPage());

    const { sql, params } = renderedWhere();
    expect(sql).toContain('("bike_rentals"."event_id" is null and "bike_rentals"."year" = $');
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
    expect(h.mockInterestForYear).toHaveBeenCalledWith("org-1", 2026);
    expect(h.mockInterestForEvent).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Bike Fleet Management 2026");
  });

  it("renders the event picker notice and reads no rentals when the year has several events", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    render(await AdminBikesPage());

    expect(screen.getByText("unavailable:event_required:bike rentals")).toBeTruthy();
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(h.mockInventoryFindMany).not.toHaveBeenCalled();
    expect(h.mockInterestForEvent).not.toHaveBeenCalled();
    expect(h.mockInterestForYear).not.toHaveBeenCalled();
  });

  it("lists A's interested members and hides those already holding an active rental in A", async () => {
    h.rentalRows = [rental("m-1", "reserved")];
    h.mockInterestForEvent.mockResolvedValue([interest("m-1", true), interest("m-2", true), interest("m-3", false)]);

    render(await AdminBikesPage());

    expect(h.mockInterestForEvent).toHaveBeenCalledWith("org-1", "event-a", 2026);
    expect(h.mockInterestForYear).not.toHaveBeenCalled();
    const card = screen.getByRole("region", { name: "Interested, no reservation yet (Main Burn)" });
    expect(card.textContent).toContain("Name m-2");
    expect(card.textContent).toContain("E-bike");
    expect(card.textContent).not.toContain("Name m-1");
    expect(card.textContent).not.toContain("Name m-3");
  });
});

describe("admin bikes page BikeRentals guard (playa-0i3qp.11.21)", () => {
  it("checks the resolved event, then reads its rentals when the feature is on", async () => {
    render(await AdminBikesPage());

    expect(h.featureLookups).toEqual([["org-1", "event-a"]]);
    expect(h.mockSelect).toHaveBeenCalled();
  });

  it("checks the organization alone on the annual path", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    render(await AdminBikesPage());

    expect(h.featureLookups).toEqual([["org-1", null]]);
  });

  it.each([
    [
      "the org turns it off",
      { preset: null, features: { BikeRentals: false } },
      { preset: null, featureOverrides: {} },
    ],
    [
      "the event's preset leaves it off",
      { preset: "theme_camp", features: { BikeRentals: true } },
      { preset: "theme_camp", featureOverrides: {} },
    ],
    [
      "the event overrides it off",
      { preset: null, features: {} },
      { preset: null, featureOverrides: { BikeRentals: false } },
    ],
    [
      "an event override cannot re-enable an org that turned it off",
      { preset: null, features: { BikeRentals: false } },
      { preset: null, featureOverrides: { BikeRentals: true } },
    ],
  ])("answers 404 and reads nothing when %s", async (_label, org, event) => {
    h.featureOrg = org;
    h.featureEvent = event;

    await expect(AdminBikesPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.featureLookups).toEqual([["org-1", "event-a"]]);
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(h.mockInventoryFindMany).not.toHaveBeenCalled();
    expect(h.mockInterestForEvent).not.toHaveBeenCalled();
  });

  it("renders when the event's override turns on what its preset leaves off", async () => {
    h.featureOrg = { preset: "theme_camp", features: { BikeRentals: true } };
    h.featureEvent = { preset: "theme_camp", featureOverrides: { BikeRentals: true } };

    render(await AdminBikesPage());

    expect(h.featureLookups).toEqual([["org-1", "event-a"]]);
    expect(h.mockSelect).toHaveBeenCalled();
  });
});
