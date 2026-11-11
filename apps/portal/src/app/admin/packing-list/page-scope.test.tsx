// @vitest-environment jsdom
import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * ADR-132 scope for the admin packing list (P1): the camp layer stays org-wide, and the request's
 * scope year (the selected event's year, or the annual year) binds the year-keyed reads, never the
 * clock. Unrenderable scopes render the scope notice and read nothing.
 */

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockRequireFeature: vi.fn(),
  mockSelect: vi.fn(),
  mockResolved: vi.fn(),
  mockCounts: vi.fn(),
  wheres: [] as unknown[],
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockRequireFeature }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: ({ scope, action, feature }: { scope: { kind: string }; action: string; feature: string }) => (
    <div role="status">{`${scope.kind} ${action} ${feature}`}</div>
  ),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.mockSelect } }));
vi.mock("@playa-os/portal-data/queries/packing", () => ({
  getResolvedPackingList: h.mockResolved,
  countPackingStatusBySlug: h.mockCounts,
  campItemIdFromSlug: (slug: string) => (slug.startsWith("camp:") ? slug.slice(5) : null),
}));
vi.mock("./packing-list-admin", () => ({
  PackingListAdmin: ({ children }: { children?: ReactNode }) => <div data-testid="packing-admin">{children}</div>,
}));

const { default: AdminPackingListPage } = await import("./page");

const CLOCK_YEAR = 2031;
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2027);
const EVENT_B_YEAR = 2028;

function categoryQuery() {
  const rows = Promise.resolve([]);
  return {
    from: () => ({
      where: (where: unknown) => {
        h.wheres.push(where);
        return { orderBy: () => rows };
      },
    }),
  };
}

const dialect = new PgDialect();

describe("admin packing list on the request scope", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(`${CLOCK_YEAR}-06-01T12:00:00Z`));
    for (const mock of [
      h.mockRequireAdminContext,
      h.mockRequireOrgContext,
      h.mockGetScope,
      h.mockRequireFeature,
      h.mockSelect,
      h.mockResolved,
      h.mockCounts,
    ]) {
      mock.mockReset();
    }
    h.wheres.length = 0;
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.mockRequireFeature.mockResolvedValue(undefined);
    h.mockSelect.mockImplementation(categoryQuery);
    h.mockResolved.mockResolvedValue([]);
    h.mockCounts.mockResolvedValue(new Map());
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("binds event A's year to both packing reads, never the clock year or event B's", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);

    render(await AdminPackingListPage());

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
    expect(h.mockRequireFeature).toHaveBeenCalledWith("Packing", "org-1", "event-a");
    // No member, so no shelter assignment to read.
    expect(h.mockResolved).toHaveBeenCalledWith({ orgId: "org-1", year: 2027, shelterScope: { kind: "none" } });
    expect(h.mockCounts).toHaveBeenCalledWith("org-1", 2027);
    for (const year of [CLOCK_YEAR, EVENT_B_YEAR]) {
      expect(h.mockResolved).not.toHaveBeenCalledWith(expect.objectContaining({ year }));
      expect(h.mockCounts).not.toHaveBeenCalledWith("org-1", year);
    }
    expect(screen.getByText(/shared by every event/).textContent).toBe(
      "The camp list is shared by every event in your camp. Member status counts cover all of 2027, so every event that year shows the same totals.",
    );
  });

  it("keeps the camp-category read org-wide on the event path", async () => {
    h.mockGetScope.mockResolvedValue(EVENT_A);

    await AdminPackingListPage();

    expect(h.wheres).toHaveLength(1);
    const query = dialect.sqlToQuery(h.wheres[0] as SQL);
    expect(query.sql).toBe('"packing_list_categories"."org_id" = $1');
    expect(query.params).toEqual(["org-1"]);
  });

  it("binds the annual scope's year and checks the feature with no event", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    render(await AdminPackingListPage());

    expect(h.mockRequireFeature).toHaveBeenCalledWith("Packing", "org-1", null);
    expect(h.mockResolved).toHaveBeenCalledWith({ orgId: "org-1", year: 2026, shelterScope: { kind: "none" } });
    expect(h.mockCounts).toHaveBeenCalledWith("org-1", 2026);
    expect(screen.getByText(/shared by every event/).textContent).toContain(
      "cover all of 2026, so every event that year shows the same totals.",
    );
  });

  it("scopes a delegated admin as an organizer once requireAdminContext admitted them", async () => {
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-2", role: "member" });
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await AdminPackingListPage();

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-2", role: "admin" }, "manage");
  });

  it("renders the scope notice with no packing read when an event must be chosen", async () => {
    h.mockGetScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [{ id: "event-a" }, { id: "event-b" }],
    });

    render(await AdminPackingListPage());

    expect(h.mockRequireFeature).toHaveBeenCalledWith("Packing", "org-1", null);
    expect(screen.getByRole("status").textContent).toBe("event_required /admin/packing-list the packing list");
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(h.mockResolved).not.toHaveBeenCalled();
    expect(h.mockCounts).not.toHaveBeenCalled();
    expect(screen.queryByTestId("packing-admin")).toBeNull();
  });
});
