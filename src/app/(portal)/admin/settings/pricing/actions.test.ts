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
  invalidate: { settingsPricing: vi.fn() },
}));

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";

import { createPricingWindow, updatePricingWindow } from "./actions";

describe("updatePricingWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEq.mockResolvedValue({ error: null });
  });

  it("updates pricing window and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "Early Bird");
    formData.set("starts_at", "2025-01-01");
    formData.set("ends_at", "2025-03-31");
    formData.set("base_amount", "400");

    await updatePricingWindow("pw-1", formData);

    expect(mockEq).toHaveBeenCalledWith("id", "pw-1");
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

    expect(mockEq).toHaveBeenCalledWith("id", "pw-2");
    expect(invalidate.settingsPricing).toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    const dbError = { message: "DB error" };
    mockEq.mockResolvedValue({ error: dbError });

    const formData = new FormData();
    formData.set("name", "Early Bird");
    formData.set("starts_at", "2025-01-01");
    formData.set("ends_at", "2025-03-31");
    formData.set("base_amount", "400");

    await updatePricingWindow("pw-1", formData);

    expect(logError).toHaveBeenCalledWith(dbError, { action: "pricing" });
    expect(invalidate.settingsPricing).not.toHaveBeenCalled();
  });
});

describe("createPricingWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
  });

  it("inserts pricing window with fee_tier_id, year, and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("fee_tier_id", "tier-abc");
    formData.set("name", "Late Registration");
    formData.set("starts_at", "2025-07-01");
    formData.set("ends_at", "2025-09-30");
    formData.set("base_amount", "600");

    await createPricingWindow(formData);

    expect(mockInsert).toHaveBeenCalledWith({
      fee_tier_id: "tier-abc",
      name: "Late Registration",
      starts_at: "2025-07-01",
      ends_at: "2025-09-30",
      base_amount: 600,
      year: new Date().getFullYear(),
    });
    expect(invalidate.settingsPricing).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    const dbError = { message: "Insert failed" };
    mockInsert.mockResolvedValue({ error: dbError });

    const formData = new FormData();
    formData.set("fee_tier_id", "tier-abc");
    formData.set("name", "Late Registration");
    formData.set("starts_at", "2025-07-01");
    formData.set("ends_at", "2025-09-30");
    formData.set("base_amount", "600");

    await createPricingWindow(formData);

    expect(logError).toHaveBeenCalledWith(dbError, { action: "pricing" });
    expect(invalidate.settingsPricing).not.toHaveBeenCalled();
  });
});
