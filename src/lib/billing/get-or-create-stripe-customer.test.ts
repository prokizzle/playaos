import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockOrgFindFirst, mockProfileFindFirst, mockReturning, mockCustomersCreate } = vi.hoisted(() => ({
  mockOrgFindFirst: vi.fn(),
  mockProfileFindFirst: vi.fn(),
  mockReturning: vi.fn(),
  mockCustomersCreate: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: { findFirst: mockOrgFindFirst },
      profiles: { findFirst: mockProfileFindFirst },
    },
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(() => ({ returning: mockReturning })) })) })),
  },
}));

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({
    customers: { create: mockCustomersCreate },
  }),
}));

import { getOrCreateStripeCustomer } from "./get-or-create-stripe-customer";

describe("getOrCreateStripeCustomer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProfileFindFirst.mockResolvedValue({ email: "owner@example.com" });
  });

  it("returns existing stripeCustomerId without calling Stripe", async () => {
    mockOrgFindFirst.mockResolvedValue({
      stripeCustomerId: "cus_existing",
      name: "Test Camp",
      ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010",
    });

    const result = await getOrCreateStripeCustomer("org-1");

    expect(result).toBe("cus_existing");
    expect(mockCustomersCreate).not.toHaveBeenCalled();
  });

  it("creates Stripe customer with name and owner email, persists ID", async () => {
    mockOrgFindFirst.mockResolvedValue({
      stripeCustomerId: null,
      name: "New Camp",
      ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010",
    });
    mockCustomersCreate.mockResolvedValue({ id: "cus_new" });
    mockReturning.mockResolvedValue([{ stripeCustomerId: "cus_new" }]);

    const result = await getOrCreateStripeCustomer("org-2");

    expect(result).toBe("cus_new");
    expect(mockCustomersCreate).toHaveBeenCalledOnce();
    expect(mockCustomersCreate).toHaveBeenCalledWith(
      { name: "New Camp", email: "owner@example.com", metadata: { orgId: "org-2" } },
      { idempotencyKey: "org:org-2:customer:create" },
    );
    expect(mockReturning).toHaveBeenCalledOnce();
  });

  it("returns winner's ID when a concurrent call already wrote the customer", async () => {
    mockOrgFindFirst
      .mockResolvedValueOnce({
        stripeCustomerId: null,
        name: "Camp A",
        ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010",
      })
      .mockResolvedValueOnce({
        stripeCustomerId: "cus_winner",
        name: "Camp A",
        ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010",
      });
    mockCustomersCreate.mockResolvedValue({ id: "cus_loser" });
    mockReturning.mockResolvedValue([]); // 0 rows updated — concurrent call won

    const result = await getOrCreateStripeCustomer("org-3");

    expect(result).toBe("cus_winner");
  });

  it("calls Stripe customers.create only once for the same org (idempotency via DB cache)", async () => {
    mockOrgFindFirst
      .mockResolvedValueOnce({
        stripeCustomerId: null,
        name: "Camp A",
        ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010",
      })
      .mockResolvedValueOnce({
        stripeCustomerId: "cus_cached",
        name: "Camp A",
        ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010",
      });
    mockCustomersCreate.mockResolvedValue({ id: "cus_cached" });
    mockReturning.mockResolvedValue([{ stripeCustomerId: "cus_cached" }]);

    await getOrCreateStripeCustomer("org-4");
    await getOrCreateStripeCustomer("org-4");

    expect(mockCustomersCreate).toHaveBeenCalledOnce();
  });

  it("throws when organization not found", async () => {
    mockOrgFindFirst.mockResolvedValue(undefined);

    await expect(getOrCreateStripeCustomer("org-missing")).rejects.toThrow("Organization org-missing not found");
  });
});
