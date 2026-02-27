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
  invalidate: { settingsFees: vi.fn() },
}));

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";

import { createFeeTier, updateFeeTier } from "./actions";

describe("updateFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEq.mockResolvedValue({ error: null });
  });

  it("updates fee tier and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(mockEq).toHaveBeenCalledWith("id", "tier-1");
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    const dbError = { message: "DB error" };
    mockEq.mockResolvedValue({ error: dbError });

    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(logError).toHaveBeenCalledWith(dbError, { action: "fees" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });
});

describe("createFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
  });

  it("inserts fee tier with current year and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(formData);

    expect(mockInsert).toHaveBeenCalledWith({
      name: "standard",
      display_name: "Standard",
      amount: 750,
      year: new Date().getFullYear(),
      guideline: null,
      description: null,
    });
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    const dbError = { message: "Insert failed" };
    mockInsert.mockResolvedValue({ error: dbError });

    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(formData);

    expect(logError).toHaveBeenCalledWith(dbError, { action: "fees" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });
});
