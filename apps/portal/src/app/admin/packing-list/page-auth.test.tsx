import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockRequireOrgContext,
  mockSelect,
  mockGetResolvedPackingList,
  mockCountPackingStatusBySlug,
  mockGetRequestEventScope,
  mockRequireEventFeatureInScope,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockSelect: vi.fn(),
  mockGetResolvedPackingList: vi.fn(),
  mockCountPackingStatusBySlug: vi.fn(),
  mockGetRequestEventScope: vi.fn(),
  mockRequireEventFeatureInScope: vi.fn(),
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: mockRequireEventFeatureInScope }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetRequestEventScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: () => null }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: mockSelect },
}));

vi.mock("@playa-os/portal-data/queries/packing", () => ({
  getResolvedPackingList: (...args: unknown[]) => mockGetResolvedPackingList(...args),
  countPackingStatusBySlug: (...args: unknown[]) => mockCountPackingStatusBySlug(...args),
  campItemIdFromSlug: (slug: string) => (slug.startsWith("camp:") ? slug.slice(5) : null),
}));

vi.mock("./packing-list-admin", () => ({
  PackingListAdmin: (_: { children?: ReactNode }) => null,
}));

const { default: AdminPackingListPage } = await import("./page");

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

describe("admin packing-list page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReset();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1" });
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mockRequireEventFeatureInScope.mockResolvedValue(undefined);
    mockSelect.mockImplementation(() => makeQuery([]));
    mockGetResolvedPackingList.mockResolvedValue([]);
    mockCountPackingStatusBySlug.mockResolvedValue(new Map());
  });

  it("requires admin access (§V.V2)", async () => {
    await AdminPackingListPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
  });

  it("gates on the Packing feature for the resolved scope", async () => {
    await AdminPackingListPage();
    expect(mockRequireEventFeatureInScope).toHaveBeenCalledWith("Packing", "org-1", null);
  });

  it("stops before any read when the feature gate throws", async () => {
    mockRequireEventFeatureInScope.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(AdminPackingListPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockSelect).not.toHaveBeenCalled();
    expect(mockGetResolvedPackingList).not.toHaveBeenCalled();
    expect(mockCountPackingStatusBySlug).not.toHaveBeenCalled();
  });

  it("scopes the camp-category query via .where() and binds the scope year (§V.V1)", async () => {
    const q1 = makeQuery([]);
    mockSelect.mockImplementation(() => q1);
    await AdminPackingListPage();
    expect(q1.where).toHaveBeenCalled();
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith({
      orgId: "org-1",
      year: 2026,
      shelterScope: { kind: "none" },
    });
    expect(mockCountPackingStatusBySlug).toHaveBeenCalledWith("org-1", 2026);
  });
});
