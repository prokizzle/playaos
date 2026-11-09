import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Admin bikes page gates (ADR-132). The admin context is the entry gate and runs before the scope
 * resolver; a delegate who passed it is scoped as an organizer of their own org; a scope the page
 * cannot render shows what to set and never touches the database.
 */

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockFeatureInScope: vi.fn(),
}));

vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockFeatureInScope }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: vi.fn(),
}));
vi.mock("@/components/event-required-notice", () => ({ EventRequiredNotice: () => null }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));
vi.mock("@playa-os/portal-data/dustjunkie/interest", () => ({
  listBikeInterestForEvent: vi.fn(() => {
    throw new Error("interest should not be read in gate-only tests");
  }),
  listBikeInterestForYear: vi.fn(() => {
    throw new Error("interest should not be read in gate-only tests");
  }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

vi.mock("./actions", () => ({ checkoutBike: vi.fn(), returnBike: vi.fn() }));
vi.mock("./bike-inventory-table", () => ({ BikeInventoryTable: () => null }));
vi.mock("./rental-queue", () => ({ RentalQueue: () => null }));
vi.mock("./return-bike-button", () => ({ ReturnBikeButton: () => null }));

const { default: AdminBikesPage } = await import("./page");

describe("admin bikes page gates", () => {
  beforeEach(() => {
    h.mockRequireAdminContext.mockReset();
    h.mockRequireOrgContext.mockReset();
    h.mockGetScope.mockReset();
    h.mockFeatureInScope.mockReset();
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    h.mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
  });

  it("gates entry with requireAdminContext before resolving the scope", async () => {
    render(await AdminBikesPage());

    expect(h.mockRequireAdminContext).toHaveBeenCalledTimes(1);
    const ctxOrder = h.mockRequireAdminContext.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY;
    const scopeOrder = h.mockGetScope.mock.invocationCallOrder[0] ?? Number.NEGATIVE_INFINITY;
    expect(ctxOrder).toBeLessThan(scopeOrder);
  });

  it("resolves no scope when the admin gate rejects", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

    await expect(AdminBikesPage()).rejects.toThrow("Forbidden");
    expect(h.mockGetScope).not.toHaveBeenCalled();
  });

  it("scopes a delegate who passed the admin gate as an organizer of their own org", async () => {
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "delegate-1", role: "member" });

    render(await AdminBikesPage());

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "delegate-1", role: "admin" }, "manage");
  });

  it("renders the no-active-year notice without touching the database", async () => {
    render(await AdminBikesPage());

    expect(screen.getByText("No active camp year — set one in Bookkeeping to enable bike rentals.")).toBeTruthy();
  });

  it("checks BikeRentals for the resolved event and reads nothing when it is off (playa-0i3qp.11.21)", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2026 });
    h.mockFeatureInScope.mockRejectedValue(new Error("NEXT_NOT_FOUND"));

    // The db and interest mocks throw a different error, so a guard that let this through would fail here.
    await expect(AdminBikesPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.mockFeatureInScope).toHaveBeenCalledWith("BikeRentals", "org-1", "event-a");
  });

  it("checks the organization's own BikeRentals on a scope with no event", async () => {
    render(await AdminBikesPage());
    expect(h.mockFeatureInScope).toHaveBeenCalledWith("BikeRentals", "org-1", null);
  });

  it("answers 404 and reads nothing when BikeRentals is off", async () => {
    h.mockFeatureInScope.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(AdminBikesPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(screen.queryByText(/No active camp year/)).toBeNull();
  });
});
