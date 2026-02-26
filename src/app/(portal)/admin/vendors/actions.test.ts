import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Shared mock functions
const mockInsert = vi.fn();
const mockDelete = vi.fn();
const mockUpdate = vi.fn();
const mockUpsert = vi.fn();

// Create chainable mock for Supabase
function createChainableMock() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  chain.from = vi.fn(() => chain);
  chain.insert = mockInsert;
  chain.update = vi.fn(() => ({
    eq: mockUpdate,
  }));
  chain.delete = vi.fn(() => ({
    eq: mockDelete,
  }));
  chain.upsert = mockUpsert;

  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => {
    const chain = createChainableMock();
    return Promise.resolve(chain);
  }),
}));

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

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-123" })),
  unwrapMutation: vi.fn((result: { error: unknown }) => {
    if (result.error) throw result.error;
  }),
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
    mockInsert.mockReturnValue({ error: null });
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
    expect(mockInsert).toHaveBeenCalledWith({
      name: "Power Co",
      contact_name: "John Doe",
      contact_email: "john@power.co",
      contact_phone: "555-1234",
      service_type: "power",
      contract_url: "https://example.com/contract.pdf",
      notes: "Reliable vendor",
      vendor_type: "contractor",
      website: "https://power.co",
      on_playa_address: "3:00 & Esplanade",
      year: new Date().getFullYear(),
    });
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when insert fails", async () => {
    mockInsert.mockReturnValueOnce({
      error: { message: "Duplicate vendor name" },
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

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Minimal Vendor",
        contact_name: null,
        contact_email: null,
        contact_phone: null,
        contract_url: null,
        notes: null,
        vendor_type: "contractor",
        website: null,
        on_playa_address: null,
      }),
    );
  });
});

describe("updateVendor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ error: null });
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
    expect(mockUpdate).toHaveBeenCalledWith("id", "vendor-1");
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockReturnValueOnce({
      error: { message: "Update failed" },
    });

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
    mockDelete.mockReturnValue({ error: null });
  });

  it("deletes vendor by ID and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");

    const result = await deleteVendor(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockDelete).toHaveBeenCalledWith("id", "vendor-1");
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when delete fails", async () => {
    mockDelete.mockReturnValueOnce({
      error: { message: "Vendor not found" },
    });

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
    mockInsert.mockReturnValue({ error: null });
  });

  it("creates payment with pending status and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("amount", "1500.50");
    formData.set("description", "Generator rental");
    formData.set("dueDate", "2025-07-15");

    const result = await createPayment(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsert).toHaveBeenCalledWith({
      vendor_id: "vendor-1",
      amount: 1500.5,
      description: "Generator rental",
      due_date: "2025-07-15",
      status: "pending",
    });
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when insert fails", async () => {
    mockInsert.mockReturnValueOnce({
      error: { message: "Insert failed" },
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

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        description: null,
        due_date: null,
        status: "pending",
      }),
    );
  });
});

describe("updatePayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ error: null });
  });

  it("updates payment fields and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("amount", "2000");
    formData.set("description", "Updated description");
    formData.set("dueDate", "2025-08-01");

    const result = await updatePayment(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdate).toHaveBeenCalledWith("id", "payment-1");
    expect(invalidate.adminVendors).toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockReturnValueOnce({
      error: { message: "Payment not found" },
    });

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
    mockUpdate.mockReturnValue({ error: null });
  });

  it("updates status and sets paid_date when status is paid", async () => {
    const formData = new FormData();
    formData.set("paymentId", "payment-1");
    formData.set("status", "paid");

    const result = await updatePaymentStatus(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdate).toHaveBeenCalledWith("id", "payment-1");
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
    mockUpdate.mockReturnValueOnce({
      error: { message: "Status update failed" },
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
});

describe("upsertVendorQuote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpsert.mockReturnValue({ error: null });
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
    expect(mockUpsert).toHaveBeenCalledWith(
      {
        vendor_id: "vendor-1",
        year: 2025,
        quote_amount: 5000,
        prior_year_amount: 4500,
        deadline: "2025-06-01",
        estimate_received: true,
        email_sent_at: "2025-05-15",
        notes: "Awaiting final quote",
      },
      { onConflict: "vendor_id,year" },
    );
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

    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        vendor_id: "vendor-1",
        year: 2025,
        quote_amount: null,
        prior_year_amount: null,
        deadline: null,
        estimate_received: false,
        email_sent_at: null,
        notes: null,
      }),
      { onConflict: "vendor_id,year" },
    );
  });

  it("returns error when upsert fails", async () => {
    mockUpsert.mockReturnValueOnce({
      error: { message: "Upsert failed" },
    });

    const formData = new FormData();
    formData.set("vendorId", "vendor-1");
    formData.set("year", "2025");

    const result = await upsertVendorQuote(formData);

    expect(result).toEqual({ success: false, error: "Upsert failed" });
    expect(invalidate.adminVendors).not.toHaveBeenCalled();
  });
});
