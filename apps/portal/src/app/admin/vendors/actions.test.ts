import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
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

// The rendered scope the forms bind (ADR-132). Default: the annual path of the configured year.
const { mockResolveRenderedEventScope } = vi.hoisted(() => ({
  mockResolveRenderedEventScope: vi.fn(),
}));
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: (...args: unknown[]) => mockResolveRenderedEventScope(...args),
}));

// Mock withErrorHandling
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: (error as Error).message,
      };
    }
  }),
}));

// Drizzle mock helpers
const {
  mockInsertValues,
  mockInsertOnConflictDoUpdate,
  mockUpdateSet,
  mockUpdateWhere,
  mockUpdateReturning,
  mockVendorFindFirst,
  mockProfileFindFirst,
  mockPaymentFindFirst,
  mockTransaction,
  mockTxLock,
  mockTxCheck,
  mockTxDelete,
  txLog,
} = vi.hoisted(() => ({
  mockInsertValues: vi.fn(),
  mockInsertOnConflictDoUpdate: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockUpdateWhere: vi.fn(),
  mockUpdateReturning: vi.fn(),
  mockVendorFindFirst: vi.fn(),
  mockProfileFindFirst: vi.fn(),
  mockPaymentFindFirst: vi.fn(),
  mockTransaction: vi.fn(),
  mockTxLock: vi.fn(),
  mockTxCheck: vi.fn(),
  mockTxDelete: vi.fn(),
  // Ordered record of the queries deleteVendor runs inside its transaction.
  txLog: [] as Array<{ op: "lock" | "check" | "delete"; table: string; where: unknown; mode?: string }>,
}));

vi.mock("@playa-os/db/client", async () => {
  const { getTableName } = await vi.importActual<typeof import("drizzle-orm")>("drizzle-orm");
  const nameOf = (table: unknown) => getTableName(table as Parameters<typeof getTableName>[0]);
  // deleteVendor's transaction: lock the vendor (select … for update), check each event-scoped
  // table for out-of-scope rows (select … limit 1), then delete.
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: (where: unknown) =>
          nameOf(table) === "vendors"
            ? {
                for: (mode: string) => {
                  txLog.push({ op: "lock", table: "vendors", where, mode });
                  return mockTxLock(mode);
                },
              }
            : {
                limit: () => {
                  txLog.push({ op: "check", table: nameOf(table), where });
                  return mockTxCheck(nameOf(table), where);
                },
              },
      }),
    }),
    delete: (table: unknown) => ({
      where: (where: unknown) => {
        txLog.push({ op: "delete", table: nameOf(table), where });
        return mockTxDelete(where);
      },
    }),
  };
  return {
    dbAdmin: {
      transaction: (cb: (t: typeof tx) => Promise<unknown>) => mockTransaction(cb, tx),
      query: {
        vendors: {
          findFirst: (...args: unknown[]) => mockVendorFindFirst(...args),
        },
        profiles: {
          findFirst: (...args: unknown[]) => mockProfileFindFirst(...args),
        },
        vendorPayments: {
          findFirst: (...args: unknown[]) => mockPaymentFindFirst(...args),
        },
      },
      // Roster subquery used inside payment where clauses.
      select: () => ({ from: () => ({ where: () => ({ roster: true }) }) }),
      insert: () => ({
        values: (...args: unknown[]) => {
          mockInsertValues(...args);
          return {
            onConflictDoUpdate: mockInsertOnConflictDoUpdate,
          };
        },
      }),
      update: () => ({
        set: (...args: unknown[]) => {
          mockUpdateSet(...args);
          return {
            where: (...args: unknown[]) => {
              mockUpdateWhere(...args);
              return { returning: mockUpdateReturning };
            },
          };
        },
      }),
    },
  };
});

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminVendors: vi.fn() },
}));

import { invalidate } from "@playa-os/portal-infra/cache";

import {
  createPayment,
  createVendor,
  deleteVendor,
  updatePayment,
  updatePaymentStatus,
  updateVendor,
  upsertVendorQuote,
} from "./actions";

// All vendor actions are finance-gated: requireFinanceAdminContext re-reads the
// profile. Default to a plain admin (passes finance). Default the current-payment
// read to "pending" so status-transition assertions have a valid source state.
// clearAllMocks() in per-describe beforeEach clears calls but preserves these impls.
beforeEach(() => {
  mockProfileFindFirst.mockResolvedValue({ role: "admin", adminRoles: null, isDeveloper: false });
  mockPaymentFindFirst.mockResolvedValue({ status: "pending" });
  mockResolveRenderedEventScope.mockResolvedValue({ kind: "annual", year: 2030 });
});

describe("createVendor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockResolvedValue(undefined);
    mockVendorFindFirst.mockResolvedValue({ id: "vendor-1" });
  });

  it("creates vendor from FormData and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "Power Co");
    formData.set("contactName", "John Doe");
    formData.set("contactEmail", "john@power.co");
    formData.set("contactPhone", "555-1234");
    formData.set("serviceType", "power");
    formData.set("contractUrl", "https://example.com/contract.pdf");
    formData.set("notes", "Reliable vendor");
    formData.set("vendorType", "contractor");
    formData.set("website", "https://power.co");
    formData.set("onPlayaAddress", "3:00 & Esplanade");

    const result = await createVendor(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Power Co",
        contactName: "John Doe",
        contactEmail: "john@power.co",
        contactPhone: "555-1234",
        serviceType: "power",
        contractUrl: "https://example.com/contract.pdf",
        notes: "Reliable vendor",
        vendorType: "contractor",
        website: "https://power.co",
        onPlayaAddress: "3:00 & Esplanade",
        year: 2030,
      }),
    );
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when insert fails", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Duplicate vendor name");
    });

    const formData = new FormData();
    formData.set("name", "Existing Vendor");
    formData.set("serviceType", "other");

    const result = await createVendor(formData);

    expect(result).toEqual({
      success: false,
      error: "Duplicate vendor name",
    });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("defaults optional fields to null when empty", async () => {
    const formData = new FormData();
    formData.set("name", "Minimal Vendor");
    formData.set("contactName", "");
    formData.set("contactEmail", "");
    formData.set("contactPhone", "");
    formData.set("serviceType", "other");
    formData.set("contractUrl", "");
    formData.set("notes", "");
    formData.set("vendorType", "");
    formData.set("website", "");
    formData.set("onPlayaAddress", "");

    await createVendor(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Minimal Vendor",
        contactName: null,
        contactEmail: null,
        contactPhone: null,
        contractUrl: null,
        notes: null,
        vendorType: "contractor",
        website: null,
        onPlayaAddress: null,
      }),
    );
  });
});

describe("updateVendor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateReturning.mockResolvedValue([{ id: "vendor-1" }]);
  });

  it("updates vendor by ID from FormData and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("name", "Updated Power Co");
    formData.set("contactName", "Jane Doe");
    formData.set("contactEmail", "jane@power.co");
    formData.set("contactPhone", "555-5678");
    formData.set("serviceType", "power");
    formData.set("contractUrl", "");
    formData.set("notes", "Updated notes");
    formData.set("vendorType", "on_playa");
    formData.set("website", "");
    formData.set("onPlayaAddress", "");

    const result = await updateVendor(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    mockUpdateReturning.mockRejectedValueOnce(new Error("Update failed"));

    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("name", "Test");
    formData.set("serviceType", "other");

    const result = await updateVendor(formData);

    expect(result).toEqual({ success: false, error: "Update failed" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("returns not found when update matches no vendor", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    const formData = new FormData();
    formData.set("vendorId", "missing-vendor");
    formData.set("name", "Missing");
    formData.set("serviceType", "other");

    const result = await updateVendor(formData);

    expect(result).toEqual({ success: false, error: "Vendor not found: missing-vendor" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });
});

describe("deleteVendor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    txLog.length = 0;
    for (const mock of [mockTransaction, mockTxLock, mockTxCheck, mockTxDelete]) mock.mockReset();
    mockTransaction.mockImplementation((cb: (tx: unknown) => Promise<unknown>, tx: unknown) => cb(tx));
    mockTxLock.mockResolvedValue([{ id: "vendor-1" }]);
    mockTxCheck.mockResolvedValue([]);
    mockTxDelete.mockResolvedValue(undefined);
  });

  it("deletes vendor by ID and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");

    const result = await deleteVendor(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockTxDelete).toHaveBeenCalledTimes(1);
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("locks the vendor for update, runs the 3 out-of-scope checks, then deletes", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");

    await deleteVendor(formData);

    expect(txLog.map(({ op, table, mode }) => ({ op, table, mode }))).toEqual([
      { op: "lock", table: "vendors", mode: "update" },
      { op: "check", table: "vendor_payments", mode: undefined },
      { op: "check", table: "vendor_quotes", mode: undefined },
      { op: "check", table: "budget_items", mode: undefined },
      { op: "delete", table: "vendors", mode: undefined },
    ]);
  });

  it("returns error when delete fails", async () => {
    mockTxDelete.mockRejectedValue(new Error("connection lost"));

    const formData = new FormData();
    formData.set("vendorId", "vendor-1");

    const result = await deleteVendor(formData);

    expect(result).toEqual({ success: false, error: "connection lost" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("returns not found when the lock finds no vendor, without checks or delete", async () => {
    mockTxLock.mockResolvedValue([]);

    const formData = new FormData();
    formData.set("vendorId", "missing-vendor");

    const result = await deleteVendor(formData);

    expect(result).toEqual({ success: false, error: "Vendor not found: missing-vendor" });
    expect(txLog.map(({ op }) => op)).toEqual(["lock"]);
    expect(mockTxCheck).not.toHaveBeenCalled();
    expect(mockTxDelete).not.toHaveBeenCalled();
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("refuses without deleting when the vendor has rows outside the scope", async () => {
    mockTxCheck.mockImplementation(async (table: string) => (table === "budget_items" ? [{ id: "item-b" }] : []));

    const formData = new FormData();
    formData.set("vendorId", "vendor-1");

    const result = await deleteVendor(formData);

    expect(result).toMatchObject({ success: false });
    expect(txLog.map(({ op }) => op)).toEqual(["lock", "check", "check", "check"]);
    expect(mockTxDelete).not.toHaveBeenCalled();
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });
});

describe("createPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockResolvedValue(undefined);
  });

  it("creates payment with pending status and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("amount", "1500.50");
    formData.set("description", "Generator rental");
    formData.set("dueDate", "2025-07-15");

    const result = await createPayment(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        vendorId: "vendor-1",
        description: "Generator rental",
        dueDate: "2025-07-15",
        status: "pending",
      }),
    );
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when insert fails", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Insert failed");
    });

    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("amount", "100");

    const result = await createPayment(formData);

    expect(result).toEqual({ success: false, error: "Insert failed" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("handles optional fields as null", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("amount", "250");
    formData.set("description", "");
    formData.set("dueDate", "");

    await createPayment(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        description: null,
        dueDate: null,
        status: "pending",
      }),
    );
  });

  it("rejects a negative payment amount", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("amount", "-100");

    const result = await createPayment(formData);

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a non-finance admin", async () => {
    mockProfileFindFirst.mockResolvedValueOnce({ role: "admin", adminRoles: ["operations"], isDeveloper: false });
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("amount", "100");

    const result = await createPayment(formData);

    expect(result).toEqual({ success: false, error: "Finance role required" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("updatePayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateReturning.mockResolvedValue([{ id: "payment-1" }]);
  });

  it("updates payment fields and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("amount", "2000");
    formData.set("description", "Updated description");
    formData.set("dueDate", "2025-08-01");

    const result = await updatePayment(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    mockUpdateReturning.mockRejectedValueOnce(new Error("Payment not found"));

    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("amount", "100");

    const result = await updatePayment(formData);

    expect(result).toEqual({
      success: false,
      error: "Payment not found",
    });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("returns not found when update matches no payment", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    const formData = new FormData();
    formData.set("paymentId", "missing-payment");
    formData.set("amount", "100");

    const result = await updatePayment(formData);

    expect(result).toEqual({ success: false, error: "Payment not found: missing-payment" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });
});

describe("updatePaymentStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateReturning.mockResolvedValue([{ id: "payment-1" }]);
  });

  it("updates status and sets paid_date when status is paid", async () => {
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "paid");

    const result = await updatePaymentStatus(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "paid",
        paidDate: expect.any(String),
      }),
    );
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("updates status without paid_date for non-paid status", async () => {
    // current "pending" → "overdue" is a valid non-paid transition
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "overdue");

    const result = await updatePaymentStatus(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "overdue",
        paidDate: null,
      }),
    );
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("rejects an invalid transition out of a terminal status", async () => {
    mockPaymentFindFirst.mockResolvedValueOnce({ status: "paid" });
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "pending");

    const result = await updatePaymentStatus(formData);

    expect(result.success).toBe(false);
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("returns a conflict when the status changed concurrently (0 rows updated)", async () => {
    // valid transition by the read, but the optimistic-guarded UPDATE matches no row
    mockUpdateReturning.mockResolvedValueOnce([]);
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "paid");

    const result = await updatePaymentStatus(formData);

    expect(result.success).toBe(false);
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    // updatePaymentStatus awaits .where() directly (no .returning()); throw there
    mockUpdateWhere.mockImplementationOnce(() => {
      throw new Error("Status update failed");
    });

    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "paid");

    const result = await updatePaymentStatus(formData);

    expect(result).toEqual({
      success: false,
      error: "Status update failed",
    });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("returns not found when status update matches no payment", async () => {
    mockPaymentFindFirst.mockResolvedValueOnce(undefined);

    const formData = new FormData();
    formData.set("paymentId", "missing-payment");
    formData.set("status", "paid");

    const result = await updatePaymentStatus(formData);

    expect(result).toEqual({ success: false, error: "Payment not found: missing-payment" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });

  it("returns validation error for unsupported payment status", async () => {
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "refunded");

    const result = await updatePaymentStatus(formData);

    expect(result).toEqual({ success: false, error: "Invalid payment status" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });
});

describe("upsertVendorQuote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
    mockVendorFindFirst.mockResolvedValue({ id: "vendor-1" });
  });

  it("upserts vendor quote with onConflict and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("year", "2025");
    formData.set("quoteAmount", "5000");
    formData.set("priorYearAmount", "4500");
    formData.set("deadline", "2025-06-01");
    formData.set("estimateReceived", "on");
    formData.set("emailSentAt", "2025-05-15");
    formData.set("notes", "Awaiting final quote");

    const result = await upsertVendorQuote(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        vendorId: "vendor-1",
        year: 2030,
        deadline: "2025-06-01",
        estimateReceived: true,
        emailSentAt: "2025-05-15",
        notes: "Awaiting final quote",
      }),
    );
    expect(mockInsertOnConflictDoUpdate).toHaveBeenCalled();
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("handles null optional fields", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("year", "2025");
    formData.set("quoteAmount", "");
    formData.set("priorYearAmount", "");
    formData.set("deadline", "");
    formData.set("emailSentAt", "");
    formData.set("notes", "");

    await upsertVendorQuote(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        vendorId: "vendor-1",
        year: 2030,
        quoteAmount: null,
        priorYearAmount: null,
        deadline: null,
        estimateReceived: false,
        emailSentAt: null,
        notes: null,
      }),
    );
  });

  it("preserves zero quote amounts", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("year", "2025");
    formData.set("quoteAmount", "0");
    formData.set("priorYearAmount", "0");

    await upsertVendorQuote(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        quoteAmount: "0",
        priorYearAmount: "0",
      }),
    );
    expect(mockInsertOnConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        set: expect.objectContaining({
          quoteAmount: "0",
          priorYearAmount: "0",
        }),
      }),
    );
  });

  it("returns error when upsert fails", async () => {
    mockInsertOnConflictDoUpdate.mockRejectedValueOnce(new Error("Upsert failed"));

    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("year", "2025");

    const result = await upsertVendorQuote(formData);

    expect(result).toEqual({ success: false, error: "Upsert failed" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });
});
