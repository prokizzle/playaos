import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

const mockEq = vi.fn();
const mockInsert = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      from: vi.fn(() => ({
        insert: mockInsert,
        update: vi.fn(() => ({ eq: mockEq })),
      })),
    }),
  ),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { settingsDiscounts: vi.fn() },
}));

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";

import { createDiscountCode, toggleDiscountCode } from "./actions";

describe("createDiscountCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
  });

  it("inserts discount code with uppercase code and current year", async () => {
    const formData = new FormData();
    formData.set("code", "earlybird");
    formData.set("description", "Early bird discount");
    formData.set("discount_type", "percentage");
    formData.set("discount_value", "10");

    await createDiscountCode(formData);

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "EARLYBIRD",
        description: "Early bird discount",
        discount_type: "percentage",
        discount_value: 10,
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

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "SUMMER25",
        max_uses: null,
        valid_from: null,
        valid_until: null,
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

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        max_uses: 100,
        valid_from: "2025-01-01",
        valid_until: "2025-12-31",
      }),
    );
  });

  it("captures exception on error and does not invalidate cache", async () => {
    const dbError = { message: "Duplicate code" };
    mockInsert.mockResolvedValue({ error: dbError });

    const formData = new FormData();
    formData.set("code", "dup");
    formData.set("description", "Duplicate");
    formData.set("discount_type", "percentage");
    formData.set("discount_value", "5");

    await createDiscountCode(formData);

    expect(logError).toHaveBeenCalledWith(dbError, { action: "discounts" });
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });
});

describe("toggleDiscountCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEq.mockResolvedValue({ error: null });
  });

  it("updates is_active and invalidates cache", async () => {
    await toggleDiscountCode("disc-1", false);

    expect(mockEq).toHaveBeenCalledWith("id", "disc-1");
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    const dbError = { message: "Update failed" };
    mockEq.mockResolvedValue({ error: dbError });

    await toggleDiscountCode("disc-1", true);

    expect(logError).toHaveBeenCalledWith(dbError, { action: "discounts" });
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });
});
