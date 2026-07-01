import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCreateCampListing = vi.hoisted(() => vi.fn());
const mockRequireOrgContext = vi.hoisted(() => vi.fn());
const mockInvalidate = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db", () => ({
  createCampListing: (...args: unknown[]) => mockCreateCampListing(...args),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { memberMarketplace: (...args: unknown[]) => mockInvalidate(...args) },
}));

// Mimic the real withErrorHandling: success → { success, data }; throw → { success:false, error, code }.
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (e) {
      const err = e as { message?: string; code?: string };
      return { success: false, error: err.message ?? "error", code: err.code };
    }
  },
}));

import { createCampListingAction } from "./actions";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const VALID = {
  category: "free",
  title: "Spare tent",
  body: "Take it, it's yours",
  replyEmail: "me@example.com",
  price: "0",
  location: "3:00 & C",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireOrgContext.mockResolvedValue({
    orgId: "org-1",
    supabaseUserId: "sb-1",
    email: "me@example.com",
  });
  mockCreateCampListing.mockResolvedValue({ id: "L1" });
});

describe("createCampListingAction", () => {
  it("creates a camp listing bound to (supabaseUserId, orgId) and invalidates the cache", async () => {
    const res = await createCampListingAction(form(VALID));
    expect(res.success).toBe(true);
    expect(mockCreateCampListing).toHaveBeenCalledWith(
      { supabaseUserId: "sb-1", orgId: "org-1" },
      expect.objectContaining({ category: "free", title: "Spare tent", replyEmail: "me@example.com", price: 0 }),
    );
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it("rejects an invalid body (empty) without calling the DB", async () => {
    const res = await createCampListingAction(form({ ...VALID, body: "" }));
    expect(res.success).toBe(false);
    expect(mockCreateCampListing).not.toHaveBeenCalled();
  });

  it("rejects an unknown category", async () => {
    const res = await createCampListingAction(form({ ...VALID, category: "bogus" }));
    expect(res.success).toBe(false);
    expect(mockCreateCampListing).not.toHaveBeenCalled();
  });

  it("surfaces the plan gate as a PLAN_LIMIT result", async () => {
    mockCreateCampListing.mockRejectedValueOnce(
      Object.assign(new Error("Your Free plan allows 0 camp-scoped marketplaces."), { code: "PLAN_LIMIT" }),
    );
    const res = await createCampListingAction(form(VALID));
    expect(res).toMatchObject({ success: false, code: "PLAN_LIMIT" });
  });
});
