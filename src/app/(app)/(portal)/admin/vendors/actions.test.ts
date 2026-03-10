import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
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

// Mock withErrorHandling
vi.mock("@/lib/errors/handler", () => ({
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
const mockInsertValues = vi.fn();
const mockInsertOnConflictDoUpdate = vi.fn();
const mockUpdateWhere = vi.fn();
const mockDeleteWhere = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return {
          onConflictDoUpdate: mockInsertOnConflictDoUpdate,
        };
      },
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => mockUpdateWhere(...args),
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => mockDeleteWhere(...args),
    }),
  },
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminVendors: vi.fn() },
}));

import { invalidate } from "@/lib/cache";

import {
  createPayment,
  createVendor,
  deleteVendor,
  updatePayment,
  updatePaymentStatus,
  updateVendor,
  upsertVendorQuote,
} from "./actions";

describe("createVendor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockResolvedValue(undefined);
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
        year: new Date().getFullYear(),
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
    mockUpdateWhere.mockResolvedValue(undefined);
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
    mockUpdateWhere.mockRejectedValueOnce(new Error("Update failed"));

    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("name", "Test");
    formData.set("serviceType", "other");

    const result = await updateVendor(formData);

    expect(result).toEqual({ success: false, error: "Update failed" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });
});

describe("deleteVendor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("deletes vendor by ID and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");

    const result = await deleteVendor(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockDeleteWhere).toHaveBeenCalled();
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when delete fails", async () => {
    mockDeleteWhere.mockRejectedValueOnce(new Error("Vendor not found"));

    const formData = new FormData();
    formData.set("vendorId", "vendor-1");

    const result = await deleteVendor(formData);

    expect(result).toEqual({ success: false, error: "Vendor not found" });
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
});

describe("updatePayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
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
    mockUpdateWhere.mockRejectedValueOnce(new Error("Payment not found"));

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
});

describe("updatePaymentStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates status and sets paid_date when status is paid", async () => {
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "paid");

    const result = await updatePaymentStatus(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("updates status without paid_date for non-paid status", async () => {
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "pending");

    const result = await updatePaymentStatus(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("Status update failed"));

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
});

describe("upsertVendorQuote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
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
        year: 2025,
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
        year: 2025,
        quoteAmount: null,
        priorYearAmount: null,
        deadline: null,
        estimateReceived: false,
        emailSentAt: null,
        notes: null,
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
