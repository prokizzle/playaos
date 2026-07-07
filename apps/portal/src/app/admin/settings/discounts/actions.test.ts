import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock auth context
vi.mock("@playa-os/portal-auth/context", () => ({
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

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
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

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { settingsDiscounts: vi.fn() },
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { createDiscountCode, toggleDiscountCode } from "./actions";

describe("createDiscountCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockResolvedValue(undefined);
  });

  it("inserts discount code with uppercase code and current year", async () => {
    const formData = new FormData();
    formData.set("code", "earlybird");
    formData.set("description", "Early bird discount");
    formData.set("discount_type", "percent");
    formData.set("discount_value", "10");

    await createDiscountCode(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "EARLYBIRD",
        description: "Early bird discount",
        discountType: "percent",
        discountValue: "10",
        year: new Date().getFullYear(),
      }),
    );
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("handles optional fields as null when not provided", async () => {
    const formData = new FormData();
    formData.set("code", "summer25");
    formData.set("description", "Summer deal");
    formData.set("discount_type", "fixed");
    formData.set("discount_value", "50");

    await createDiscountCode(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "SUMMER25",
        maxUses: null,
        validFrom: null,
        validUntil: null,
      }),
    );
  });

  it("parses max_uses and date fields when provided", async () => {
    const formData = new FormData();
    formData.set("code", "limited");
    formData.set("description", "Limited use");
    formData.set("discount_type", "fixed");
    formData.set("discount_value", "25");
    formData.set("max_uses", "100");
    formData.set("valid_from", "2025-01-01");
    formData.set("valid_until", "2025-12-31");

    await createDiscountCode(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        maxUses: 100,
        validFrom: "2025-01-01",
        validUntil: "2025-12-31",
      }),
    );
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Duplicate code");
    });

    const formData = new FormData();
    formData.set("code", "dup");
    formData.set("description", "Duplicate");
    formData.set("discount_type", "percent");
    formData.set("discount_value", "5");

    await createDiscountCode(formData);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "createDiscountCode" });
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });
});

describe("toggleDiscountCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates is_active and invalidates cache", async () => {
    await toggleDiscountCode("disc-1", false);

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("Update failed"));

    await toggleDiscountCode("disc-1", true);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "toggleDiscountCode" });
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });
});
