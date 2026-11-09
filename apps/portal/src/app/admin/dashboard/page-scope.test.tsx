import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: function AdminScopeUnavailable() {
    return null;
  },
}));
vi.mock("@/components/skeletons", () => ({ SectionSkeleton: () => null, StatsRowSkeleton: () => null }));
vi.mock("./sections/dashboard-header", () => ({
  DashboardHeader: function DashboardHeader() {
    return null;
  },
}));
vi.mock("./sections/onboarding-section", () => ({
  OnboardingSection: function OnboardingSection() {
    return null;
  },
}));
vi.mock("./sections/dashboard-stats", () => ({
  DashboardStats: function DashboardStats() {
    return null;
  },
}));
vi.mock("./sections/needs-attention", () => ({
  NeedsAttention: function NeedsAttention() {
    return null;
  },
}));

const { default: AdminDashboardPage } = await import("./page");
const { AdminScopeUnavailable } = await import("@/components/admin-scope-unavailable");
const { DashboardHeader } = await import("./sections/dashboard-header");
const { DashboardStats } = await import("./sections/dashboard-stats");
const { NeedsAttention } = await import("./sections/needs-attention");
const { OnboardingSection } = await import("./sections/onboarding-section");

interface Element {
  type?: unknown;
  props?: Record<string, unknown>;
}

/** Every element of `type` in the tree, in document order. */
function findAll(node: unknown, type: unknown, found: Element[] = []): Element[] {
  if (node == null || typeof node !== "object") return found;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, type, found);
    return found;
  }
  const el = node as Element;
  if (el.type === type) found.push(el);
  findAll(el.props?.children, type, found);
  return found;
}

const ADMIN = { orgId: "org-1", profileId: "p-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" });

describe("admin dashboard page event scope (ADR-132)", () => {
  beforeEach(() => {
    h.mockRequireAdminContext.mockReset().mockResolvedValue(ADMIN);
    h.mockGetScope.mockReset().mockResolvedValue(EVENT_A);
  });

  it("calls requireAdminContext before resolving any scope", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new Error("admin only"));

    await expect(AdminDashboardPage()).rejects.toThrow("admin only");

    expect(h.mockGetScope).not.toHaveBeenCalled();
  });

  it("resolves the scope once and hands the selected event to every scoped section", async () => {
    const tree = await AdminDashboardPage();

    expect(h.mockGetScope).toHaveBeenCalledTimes(1);
    expect(h.mockGetScope).toHaveBeenCalledWith(ADMIN, "manage");
    for (const section of [DashboardHeader, DashboardStats, NeedsAttention]) {
      const [el] = findAll(tree, section);
      expect(el?.props?.scope).toBe(EVENT_A);
    }
    expect(findAll(tree, AdminScopeUnavailable)).toHaveLength(0);
  });

  it("keeps a no-event org on the annual year", async () => {
    const annual = { kind: "annual", year: 2026 };
    h.mockGetScope.mockResolvedValue(annual);

    const tree = await AdminDashboardPage();

    expect(findAll(tree, DashboardStats)[0]?.props?.scope).toBe(annual);
    expect(findAll(tree, NeedsAttention)[0]?.props?.scope).toBe(annual);
  });

  it("asks the admin to choose an event when the year has several, and renders no year's counts", async () => {
    const ambiguous = { kind: "event_required", year: 2026, candidates: [] };
    h.mockGetScope.mockResolvedValue(ambiguous);

    const tree = await AdminDashboardPage();

    const [notice] = findAll(tree, AdminScopeUnavailable);
    expect(notice?.props).toMatchObject({ scope: ambiguous, action: "/admin/dashboard" });
    expect(findAll(tree, DashboardStats)).toHaveLength(0);
    expect(findAll(tree, NeedsAttention)).toHaveLength(0);
    // The greeting and onboarding are org-wide, so they stay, with no countdown.
    expect(findAll(tree, DashboardHeader)[0]?.props?.scope).toBeNull();
    expect(findAll(tree, OnboardingSection)).toHaveLength(1);
  });

  it("scopes a delegated admin as an organizer once the admin gate has admitted them", async () => {
    const delegate = { orgId: "org-1", profileId: "p-2", role: "member" };
    h.mockRequireAdminContext.mockResolvedValue(delegate);

    await AdminDashboardPage();

    expect(h.mockGetScope).toHaveBeenCalledWith({ ...delegate, role: "admin" }, "manage");
  });
});
