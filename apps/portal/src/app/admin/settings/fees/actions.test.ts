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

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: vi.fn(),
}));

// Drizzle mock helpers
const mockInsertValues = vi.fn();
const mockUpdateWhere = vi.fn();
const mockUpdateReturning = vi.fn();
const mockDeleteReturning = vi.fn();
// FIFO queue of results for the chained `db.select().from().where().limit()` —
// deleteFeeTier issues three such selects (duesPayments, feeAssignments,
// pricingWindows) in parallel.
const mockSelectQueue: Array<Array<{ id: string }>> = [];

vi.mock("@playa-os/db/client", () => ({
  db: {
    insert: () => ({
      values: (...args: unknown[]) => mockInsertValues(...args),
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => {
          // `update().set().where()` is awaited directly by updateFeeTier, AND has
          // `.returning()` chained by setFeeTierActive. Return a Promise with
          // `.returning` attached as a non-enumerable property to satisfy both.
          const promise = Promise.resolve(mockUpdateWhere(...args)) as Promise<unknown> & {
            returning: () => unknown;
          };
          promise.returning = () => mockUpdateReturning(...args);
          return promise;
        },
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => ({
        returning: () => mockDeleteReturning(...args),
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(mockSelectQueue.shift() ?? []),
        }),
      }),
    }),
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    settingsFees: vi.fn(),
    memberPayDues: vi.fn(),
  },
}));

import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { createFeeTier, deleteFeeTier, setFeeTierActive, updateFeeTier } from "./actions";

const FINANCE_ERROR_MESSAGE = "Finance role required.";

describe("updateFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates fee tier and invalidates cache (admin + member)", async () => {
    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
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
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("display_name", "Standard");
    formData.set("amount", "500");

    await updateFeeTier("tier-1", formData);

    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "updateFeeTier",
    });
  });
});

describe("createFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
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
    expect(invalidate.memberPayDues).toHaveBeenCalled();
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
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("name", "standard");
    formData.set("display_name", "Standard");
    formData.set("amount", "750");

    await createFeeTier(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "createFeeTier",
    });
  });
});

describe("deleteFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockSelectQueue.length = 0;
  });

  it("deletes the tier scoped to org and invalidates cache", async () => {
    // No references in duesPayments, feeAssignments, or pricingWindows
    mockSelectQueue.push([], [], []);
    mockDeleteReturning.mockResolvedValueOnce([{ id: "tier-1" }]);

    await deleteFeeTier("tier-1");

    expect(mockDeleteReturning).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockSelectQueue.push([], [], []);
    mockDeleteReturning.mockResolvedValueOnce([]);

    await deleteFeeTier("tier-from-another-org");

    // No invalidation when no rows were touched
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    // ValidationError surfaced via withErrorHandling → logError captures it
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "deleteFeeTier" });
  });

  it("captures exception on DB error and does not invalidate cache", async () => {
    mockSelectQueue.push([], [], []);
    mockDeleteReturning.mockRejectedValueOnce(new Error("DB down"));

    await deleteFeeTier("tier-1");

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "deleteFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses delete when the tier is referenced by a dues_payments row", async () => {
    // duesPayments returns a referencing row; feeAssignments and pricingWindows empty
    mockSelectQueue.push([{ id: "payment-1" }], [], []);

    await deleteFeeTier("tier-in-use");

    // Delete must NOT be issued, cache must NOT be invalidated
    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    // ValidationError logged with the in-use message via withErrorHandling
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "This tier has pricing windows, payments, or assignments configured — deactivate it instead of deleting.",
      }),
      { action: "deleteFeeTier" },
    );
  });

  it("refuses delete when the tier is referenced by a fee_assignments row", async () => {
    // duesPayments empty; feeAssignments returns a referencing row; pricingWindows empty
    mockSelectQueue.push([], [{ id: "assignment-1" }], []);

    await deleteFeeTier("tier-in-use");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "This tier has pricing windows, payments, or assignments configured — deactivate it instead of deleting.",
      }),
      { action: "deleteFeeTier" },
    );
  });

  it("refuses delete when the tier is referenced by a pricing_windows row", async () => {
    // duesPayments and feeAssignments empty; pricingWindows returns a referencing row.
    // Without this guard the FK's ON DELETE CASCADE would silently drop the windows.
    mockSelectQueue.push([], [], [{ id: "window-1" }]);

    await deleteFeeTier("tier-in-use");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "This tier has pricing windows, payments, or assignments configured — deactivate it instead of deleting.",
      }),
      { action: "deleteFeeTier" },
    );
  });

  it("refuses when caller lacks finance role and does not query refs or delete", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await deleteFeeTier("tier-1");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "deleteFeeTier",
    });
  });
});

describe("setFeeTierActive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
  });

  it("toggles isActive scoped to org and invalidates cache", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "tier-1" }]);

    await setFeeTierActive("tier-1", false);

    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    await setFeeTierActive("tier-from-another-org", true);

    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "setFeeTierActive" });
  });

  it("captures exception on DB error and does not invalidate cache", async () => {
    mockUpdateReturning.mockRejectedValueOnce(new Error("DB down"));

    await setFeeTierActive("tier-1", true);

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "setFeeTierActive" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await setFeeTierActive("tier-1", true);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "setFeeTierActive",
    });
  });
});
