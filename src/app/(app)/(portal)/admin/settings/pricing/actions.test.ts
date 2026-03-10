import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock Clerk auth
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

// Drizzle mock helpers
const mockInsertValues = vi.fn();
const mockUpdateWhere = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    insert: () => ({
      values: (...args: unknown[]) => mockInsertValues(...args),
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => mockUpdateWhere(...args),
      }),
    }),
  },
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { settingsPricing: vi.fn() },
}));

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";

import { createPricingWindow, updatePricingWindow } from "./actions";

describe("updatePricingWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates pricing window and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "Early Bird");
    formData.set("starts_at", "2025-01-01");
    formData.set("ends_at", "2025-03-31");
    formData.set("base_amount", "400");

    await updatePricingWindow("pw-1", formData);

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsPricing).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("passes nullable min_amount and max_amount when provided", async () => {
    const formData = new FormData();
    formData.set("name", "Standard");
    formData.set("starts_at", "2025-04-01");
    formData.set("ends_at", "2025-06-30");
    formData.set("base_amount", "500");
    formData.set("min_amount", "300");
    formData.set("max_amount", "800");

    await updatePricingWindow("pw-2", formData);

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsPricing).toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB error"));

    const formData = new FormData();
    formData.set("name", "Early Bird");
    formData.set("starts_at", "2025-01-01");
    formData.set("ends_at", "2025-03-31");
    formData.set("base_amount", "400");

    await updatePricingWindow("pw-1", formData);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "updatePricingWindow" });
    expect(invalidate.settingsPricing).not.toHaveBeenCalled();
  });
});

describe("createPricingWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue(undefined);
  });

  it("inserts pricing window with fee_tier_id, year, and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("fee_tier_id", "tier-abc");
    formData.set("name", "Late Registration");
    formData.set("starts_at", "2025-07-01");
    formData.set("ends_at", "2025-09-30");
    formData.set("base_amount", "600");

    await createPricingWindow(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        feeTierId: "tier-abc",
        name: "Late Registration",
        startsAt: "2025-07-01",
        endsAt: "2025-09-30",
        baseAmount: "600",
        year: new Date().getFullYear(),
      }),
    );
    expect(invalidate.settingsPricing).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Insert failed");
    });

    const formData = new FormData();
    formData.set("fee_tier_id", "tier-abc");
    formData.set("name", "Late Registration");
    formData.set("starts_at", "2025-07-01");
    formData.set("ends_at", "2025-09-30");
    formData.set("base_amount", "600");

    await createPricingWindow(formData);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "createPricingWindow" });
    expect(invalidate.settingsPricing).not.toHaveBeenCalled();
  });
});
