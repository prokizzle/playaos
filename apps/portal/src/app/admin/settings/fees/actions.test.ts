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

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { settingsFees: vi.fn() },
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { createFeeTier, updateFeeTier } from "./actions";

describe("updateFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates fee tier and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB error"));

    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "updateFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });
});

describe("createFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue(undefined);
  });

  it("inserts fee tier with current year and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "standard",
        displayName: "Standard",
        amount: "750",
        year: new Date().getFullYear(),
        guideline: null,
        description: null,
      }),
    );
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Insert failed");
    });

    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(formData);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "createFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });
});
