import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockRequireOrgContext, mockSelect } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: mockSelect },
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
    groupBy: ReturnType<typeof vi.fn>;
  };
  query.from = vi.fn().mockReturnValue(query);
  query.where = vi.fn().mockReturnValue(query);
  query.orderBy = vi.fn().mockReturnValue(query);
  query.groupBy = vi.fn().mockResolvedValue(result);
  // page calls .orderBy() and awaits — keep that path resolving via the
  // promise constructor (Promise.resolve(result)).
  return query;
}

describe("admin packing-list page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1" });
    mockSelect.mockImplementation(() => makeQuery([]));
  });

  it("requires admin access (§V.V2)", async () => {
    await AdminPackingListPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
  });

  it("scopes queries via .where() (§V.V1)", async () => {
    const q1 = makeQuery([]);
    const q2 = makeQuery([]);
    const q3 = makeQuery([]);
    mockSelect.mockReturnValueOnce(q1).mockReturnValueOnce(q2).mockReturnValueOnce(q3);
    await AdminPackingListPage();
    // All three select chains must call .where() to enforce orgId scoping.
    expect(q1.where).toHaveBeenCalled();
    expect(q2.where).toHaveBeenCalled();
    expect(q3.where).toHaveBeenCalled();
    // Third chain (usage counts) MUST aggregate in SQL via GROUP BY — locks
    // against regression to row-by-row JS counting.
    expect(q3.groupBy).toHaveBeenCalled();
  });
});
