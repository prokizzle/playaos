import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockSelect: vi.fn(),
  mockGetScope: vi.fn(),
  mockRoster: vi.fn(),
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
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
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
  AdminScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <div data-testid="scope-unavailable">{`${scope.kind} ${action}`}</div>
  ),
}));

vi.mock("@playa-os/db", () => ({
  getEventBuildWeekHeadcount: vi.fn().mockResolvedValue(undefined),
  getEventDailyHeadcount: vi.fn().mockResolvedValue([]),
  getEventStrikeCrewHeadcount: vi.fn().mockResolvedValue(undefined),
  getEventTshirtSizeTotals: vi.fn().mockResolvedValue([]),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.mockSelect } }));

vi.mock("@playa-os/portal-data/queries/event-phase", () => ({
  getEventPhaseBounds: vi.fn().mockResolvedValue({ start: "2026-08-30", end: "2026-09-07" }),
}));

vi.mock("@playa-os/portal-data/queries/event-logistics", () => ({ listHeadcountEventRoster: h.mockRoster }));

vi.mock("./meals-section", () => ({ MealsSection: () => null }));

const { default: HeadcountsPage } = await import("./page");
const { default: DietaryHeadcountPage } = await import("./dietary/page");
const { default: ArrivalsHeadcountPage } = await import("./arrivals/page");
const { default: TshirtHeadcountPage } = await import("./tshirts/page");
const { default: HeadcountDetailPage } = await import("./[date]/page");

function makeQuery(result: unknown[]) {
  const query = Promise.resolve(result) as Promise<unknown[]> & {
    from: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    orderBy: ReturnType<typeof vi.fn>;
  };
  query.from = vi.fn().mockReturnValue(query);
  query.where = vi.fn().mockReturnValue(query);
  query.orderBy = vi.fn().mockResolvedValue(result);
  return query;
}

const PAGES = [
  ["index", "/admin/headcounts", () => HeadcountsPage()],
  ["dietary", "/admin/headcounts/dietary", () => DietaryHeadcountPage()],
  ["arrivals", "/admin/headcounts/arrivals", () => ArrivalsHeadcountPage()],
  ["tshirts", "/admin/headcounts/tshirts", () => TshirtHeadcountPage()],
  [
    "date detail",
    "/admin/headcounts/2026-08-25",
    () => HeadcountDetailPage({ params: Promise.resolve({ date: "2026-08-25" }) }),
  ],
] as const;

describe("admin headcount pages: gate and scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.mockRoster.mockResolvedValue([]);
    h.mockSelect.mockImplementation(() => makeQuery([]));
  });

  it.each(PAGES)("requires admin access for the %s page", async (_name, _action, loadPage) => {
    await loadPage();

    expect(h.mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(h.mockRequireOrgContext).not.toHaveBeenCalled();
    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });

  it.each(PAGES)(
    "denies a caller the admin gate rejects on the %s page, before any scope",
    async (_n, _a, loadPage) => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      await expect(loadPage()).rejects.toThrow("Forbidden");
      expect(h.mockGetScope).not.toHaveBeenCalled();
      expect(h.mockSelect).not.toHaveBeenCalled();
      expect(h.mockRoster).not.toHaveBeenCalled();
    },
  );

  it.each(PAGES)("scopes an admitted delegate as an organizer on the %s page", async (_name, _action, loadPage) => {
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-2", role: "member" });

    await loadPage();

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-2", role: "admin" }, "manage");
  });

  it.each(PAGES)("shows the event-required notice and reads nothing on the %s page", async (_name, action, load) => {
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    render(await load());

    expect(screen.getByTestId("scope-unavailable").textContent).toBe(`event_required ${action}`);
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(h.mockRoster).not.toHaveBeenCalled();
  });

  it.each(PAGES)("passes year_required to the shared notice on the %s page", async (_name, action, load) => {
    h.mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    render(await load());

    expect(screen.getByTestId("scope-unavailable").textContent).toBe(`year_required ${action}`);
  });
});
