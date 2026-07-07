import { beforeEach, describe, expect, it, vi } from "vitest";

interface Row {
  [key: string]: unknown;
}

const { mockSelect, mockTryUsers } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockTryUsers: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: mockSelect } }));
vi.mock("@playa-os/db/schema", () => ({ duesPayments: {}, profiles: {}, scholarships: {} }));
vi.mock("@playa-os/portal-data/payments/succeeded-payments", () => ({ tryUsersWithSucceededPayment: mockTryUsers }));
vi.mock("drizzle-orm", () => ({
  and: vi.fn(),
  asc: vi.fn(),
  desc: vi.fn(),
  eq: vi.fn(),
  gt: vi.fn(),
  inArray: vi.fn(),
}));
vi.mock("drizzle-orm/pg-core", () => ({ alias: vi.fn(() => ({})) }));

import { loadAdminScholarshipsData } from "./page-data";

// Each dbAdmin.select() returns a chainable builder that resolves to the next queued result.
function queueSelects(results: Row[][]) {
  let idx = 0;
  mockSelect.mockImplementation(() => {
    const result = results[idx++] ?? [];
    const builder = Object.assign(Promise.resolve(result), {
      from: () => builder,
      leftJoin: () => builder,
      where: () => builder,
      orderBy: () => builder,
    });
    return builder;
  });
}

const SCHOLARSHIPS = [
  { id: "sch-1", userId: "user-1", status: "assigned", profileId: "user-1", discountAmount: "100", profileName: "A" },
  { id: "sch-2", userId: "user-9", status: "used", profileId: "user-9", discountAmount: "50", profileName: "B" },
];
const MEMBERS = [
  { id: "user-1", name: "A", email: "a@x.com" },
  { id: "user-2", name: "C", email: "c@x.com" },
];

describe("loadAdminScholarshipsData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns rows, available members (excluding scholarship holders), and the succeeded-payment set", async () => {
    queueSelects([SCHOLARSHIPS, MEMBERS, []]);
    mockTryUsers.mockResolvedValue({ users: new Set(["user-1"]), errorMessage: null, error: null });

    const data = await loadAdminScholarshipsData("org-1", 2026);

    expect(data.scholarshipRows).toHaveLength(2);
    // user-1 holds a scholarship → excluded; user-2 does not → available.
    expect(data.availableMembers.map((m) => m.id)).toEqual(["user-2"]);
    expect(data.usersWithSucceededPayment.has("user-1")).toBe(true);
    expect(data.paymentLookupErrorMessage).toBeNull();
    expect(data.stats).toMatchObject({ totalAssigned: 1, totalUsed: 1 });
    // Only assigned recipients are looked up.
    expect(mockTryUsers).toHaveBeenCalledWith(expect.anything(), ["user-1"], "org-1");
  });

  it("surfaces the degraded message when the succeeded-payment lookup fails", async () => {
    queueSelects([SCHOLARSHIPS, MEMBERS, []]);
    mockTryUsers.mockResolvedValue({ users: new Set(), errorMessage: "lookup-degraded", error: new Error("boom") });

    const data = await loadAdminScholarshipsData("org-1", 2026);

    expect(data.paymentLookupErrorMessage).toBe("lookup-degraded");
    expect(data.usersWithSucceededPayment.size).toBe(0);
  });
});
