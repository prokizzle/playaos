import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Shared mock functions
const mockInsert = vi.fn();
const mockUpdate = vi.fn();
const mockSelect = vi.fn();
const mockEq = vi.fn();
const mockIs = vi.fn();
const mockOrder = vi.fn();
const mockLimit = vi.fn();

// Create chainable mock for Supabase
function createChainableMock() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  chain.from = vi.fn(() => chain);
  chain.select = mockSelect;
  chain.insert = mockInsert;
  chain.update = vi.fn(() => ({
    eq: mockUpdate,
  }));
  chain.eq = mockEq;
  chain.is = mockIs;
  chain.order = mockOrder;
  chain.limit = mockLimit;

  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => {
    const chain = createChainableMock();
    // getPresenceList: .from().select().is().order()
    // getActiveMembers: .from().select().eq().order()
    // getCheckinHistory: .from().select().order().limit()
    mockSelect.mockReturnValue(chain);
    mockEq.mockReturnValue(chain);
    mockIs.mockReturnValue(chain);
    mockOrder.mockReturnValue(chain);
    mockLimit.mockReturnValue(chain);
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
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminCheckin: vi.fn() },
}));

import { invalidate } from "@/lib/cache";

import { checkIn, checkOut, getActiveMembers, getCheckinHistory, getPresenceList } from "./actions";

describe("getPresenceList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns mapped presence data", async () => {
    const mockData = [
      {
        id: "checkin-1",
        user_id: "user-1",
        type: "general",
        checked_in_at: "2025-08-25T10:00:00Z",
        notes: "Working on build",
        profile: {
          id: "user-1",
          name: "Alice Smith",
          email: "alice@test.com",
        },
      },
      {
        id: "checkin-2",
        user_id: "user-2",
        type: "placement",
        checked_in_at: "2025-08-25T11:00:00Z",
        notes: null,
        profile: {
          id: "user-2",
          name: "Bob Jones",
          email: "bob@test.com",
        },
      },
    ];

    // Terminal call in the chain is .order() which resolves
    mockOrder.mockResolvedValueOnce({ data: mockData, error: null });

    const result = await getPresenceList();

    expect(result).toEqual([
      {
        checkinId: "checkin-1",
        userId: "user-1",
        name: "Alice Smith",
        email: "alice@test.com",
        type: "general",
        checkedInAt: "2025-08-25T10:00:00Z",
        notes: "Working on build",
      },
      {
        checkinId: "checkin-2",
        userId: "user-2",
        name: "Bob Jones",
        email: "bob@test.com",
        type: "placement",
        checkedInAt: "2025-08-25T11:00:00Z",
        notes: null,
      },
    ]);
  });

  it("returns empty array on error", async () => {
    mockOrder.mockResolvedValueOnce({
      data: null,
      error: { message: "Database error" },
    });

    const result = await getPresenceList();

    expect(result).toEqual([]);
  });

  it("handles null profile gracefully", async () => {
    const mockData = [
      {
        id: "checkin-1",
        user_id: "user-1",
        type: "general",
        checked_in_at: "2025-08-25T10:00:00Z",
        notes: null,
        profile: null,
      },
    ];

    mockOrder.mockResolvedValueOnce({ data: mockData, error: null });

    const result = await getPresenceList();

    expect(result).toEqual([
      {
        checkinId: "checkin-1",
        userId: "user-1",
        name: "Unknown",
        email: "",
        type: "general",
        checkedInAt: "2025-08-25T10:00:00Z",
        notes: null,
      },
    ]);
  });
});

describe("getActiveMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns mapped active members", async () => {
    const mockData = [
      { id: "user-1", name: "Alice Smith", email: "alice@test.com" },
      { id: "user-2", name: null, email: "bob@test.com" },
    ];

    mockOrder.mockResolvedValueOnce({ data: mockData, error: null });

    const result = await getActiveMembers();

    expect(result).toEqual([
      { id: "user-1", name: "Alice Smith", email: "alice@test.com" },
      { id: "user-2", name: "Unknown", email: "bob@test.com" },
    ]);
  });

  it("returns empty array when no active members", async () => {
    mockOrder.mockResolvedValueOnce({ data: null, error: null });

    const result = await getActiveMembers();

    expect(result).toEqual([]);
  });
});

describe("getCheckinHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns mapped history entries", async () => {
    const mockData = [
      {
        id: "checkin-1",
        user_id: "user-1",
        type: "donation",
        checked_in_at: "2025-08-25T10:00:00Z",
        checked_out_at: "2025-08-25T14:00:00Z",
        notes: "Drop-off",
        profile: {
          id: "user-1",
          name: "Alice Smith",
          email: "alice@test.com",
        },
      },
    ];

    mockLimit.mockResolvedValueOnce({ data: mockData, error: null });

    const result = await getCheckinHistory();

    expect(result).toEqual([
      {
        id: "checkin-1",
        userId: "user-1",
        name: "Alice Smith",
        email: "alice@test.com",
        type: "donation",
        checkedInAt: "2025-08-25T10:00:00Z",
        checkedOutAt: "2025-08-25T14:00:00Z",
        notes: "Drop-off",
      },
    ]);
  });

  it("returns empty array on error", async () => {
    mockLimit.mockResolvedValueOnce({
      data: null,
      error: { message: "Database error" },
    });

    const result = await getCheckinHistory();

    expect(result).toEqual([]);
  });
});

describe("checkIn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
  });

  it("inserts checkin with type and notes, then invalidates cache", async () => {
    const result = await checkIn("user-1", "placement", "Placing shelter");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsert).toHaveBeenCalledWith({
      user_id: "user-1",
      type: "placement",
      notes: "Placing shelter",
    });
    expect(invalidate.adminCheckin).toHaveBeenCalled();
  });

  it("defaults type to general when empty string", async () => {
    await checkIn("user-1", "", "");

    expect(mockInsert).toHaveBeenCalledWith({
      user_id: "user-1",
      type: "general",
      notes: null,
    });
  });

  it("returns error when insert fails", async () => {
    mockInsert.mockResolvedValueOnce({
      error: { message: "Insert failed" },
    });

    const result = await checkIn("user-1", "general", "");

    expect(result).toEqual({ success: false, error: "Insert failed" });
    expect(invalidate.adminCheckin).not.toHaveBeenCalled();
  });
});

describe("checkOut", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates checked_out_at and invalidates cache", async () => {
    const result = await checkOut("checkin-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdate).toHaveBeenCalledWith("id", "checkin-1");
    expect(invalidate.adminCheckin).toHaveBeenCalled();
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockResolvedValueOnce({
      error: { message: "Update failed" },
    });

    const result = await checkOut("checkin-1");

    expect(result).toEqual({ success: false, error: "Update failed" });
    expect(invalidate.adminCheckin).not.toHaveBeenCalled();
  });
});
