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

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    MEMBER_CHECKED_IN: "Member Checked In",
    MEMBER_CHECKED_OUT: "Member Checked Out",
  },
  track: vi.fn(),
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

vi.mock("@/lib/cache", () => ({
  invalidate: { adminCheckin: vi.fn() },
}));

// Drizzle mock helpers
const mockSelectChainResults: unknown[][] = [];
const mockInsertValues = vi.fn();
const mockUpdateWhere = vi.fn();

// biome-ignore lint/suspicious/noExplicitAny: mock chain builder
function makeSelectChain(result: unknown[]): any {
  // biome-ignore lint/suspicious/noExplicitAny: mock chain builder
  const chain: Record<string, any> = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.leftJoin = vi.fn(() => chain);
  chain.limit = vi.fn(() => Promise.resolve(result));
  // biome-ignore lint/suspicious/noThenProperty: mock thenable
  chain.then = (resolve: (val: unknown) => void) => Promise.resolve(result).then(resolve);
  return chain;
}

const mockFindFirst = vi.fn();
const mockFindFirstProfile = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: vi.fn(() => {
      const result = mockSelectChainResults.shift() ?? [];
      return makeSelectChain(result);
    }),
    insert: () => ({
      values: (...args: unknown[]) => ({
        // Direct await form: tests can do `mockInsertValues.mockResolvedValue(...)`
        // for void-returning inserts; `.returning()` form is exercised by checkIn.
        // biome-ignore lint/suspicious/noThenProperty: drizzle's builder is thenable
        then: (resolve: (val: unknown) => void, reject?: (err: unknown) => void) =>
          Promise.resolve(mockInsertValues(...args)).then(resolve, reject),
        returning: () => mockInsertValues(...args),
      }),
    }),
    update: () => ({
      set: () => ({ where: mockUpdateWhere }),
    }),
    query: {
      checkinLog: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirstProfile(...args),
      },
    },
  },
}));

import { invalidate } from "@/lib/cache";

import { checkIn, checkOut, getActiveMembers, getCheckinHistory, getPresenceList } from "./actions";

describe("getPresenceList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectChainResults.length = 0;
  });

  it("returns mapped presence data", async () => {
    const mockData = [
      {
        id: "checkin-1",
        userId: "user-1",
        type: "general",
        checkedInAt: "2025-08-25T10:00:00Z",
        notes: "Working on build",
        profileName: "Alice Smith",
        profileEmail: "alice@test.com",
      },
      {
        id: "checkin-2",
        userId: "user-2",
        type: "placement",
        checkedInAt: "2025-08-25T11:00:00Z",
        notes: null,
        profileName: "Bob Jones",
        profileEmail: "bob@test.com",
      },
    ];

    mockSelectChainResults.push(mockData);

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

  it("returns empty array when no active checkins", async () => {
    mockSelectChainResults.push([]);

    const result = await getPresenceList();

    expect(result).toEqual([]);
  });

  it("handles null profile name gracefully", async () => {
    const mockData = [
      {
        id: "checkin-1",
        userId: "user-1",
        type: "general",
        checkedInAt: "2025-08-25T10:00:00Z",
        notes: null,
        profileName: null,
        profileEmail: null,
      },
    ];

    mockSelectChainResults.push(mockData);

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
    mockSelectChainResults.length = 0;
  });

  it("returns mapped active members", async () => {
    const mockData = [
      { id: "user-1", name: "Alice Smith", email: "alice@test.com" },
      { id: "user-2", name: null, email: "bob@test.com" },
    ];

    mockSelectChainResults.push(mockData);

    const result = await getActiveMembers();

    expect(result).toEqual([
      { id: "user-1", name: "Alice Smith", email: "alice@test.com" },
      { id: "user-2", name: "Unknown", email: "bob@test.com" },
    ]);
  });

  it("returns empty array when no active members", async () => {
    mockSelectChainResults.push([]);

    const result = await getActiveMembers();

    expect(result).toEqual([]);
  });
});

describe("getCheckinHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectChainResults.length = 0;
  });

  it("returns mapped history entries", async () => {
    const mockData = [
      {
        id: "checkin-1",
        userId: "user-1",
        type: "donation",
        checkedInAt: "2025-08-25T10:00:00Z",
        checkedOutAt: "2025-08-25T14:00:00Z",
        notes: "Drop-off",
        profileName: "Alice Smith",
        profileEmail: "alice@test.com",
      },
    ];

    mockSelectChainResults.push(mockData);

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

  it("returns empty array when no history", async () => {
    mockSelectChainResults.push([]);

    const result = await getCheckinHistory();

    expect(result).toEqual([]);
  });

  it("falls back to 'Unknown' and '' for null profile fields in history", async () => {
    const mockData = [
      {
        id: "checkin-1",
        userId: "user-1",
        type: "general",
        checkedInAt: "2025-08-25T10:00:00Z",
        checkedOutAt: null,
        notes: null,
        profileName: null,
        profileEmail: null,
      },
    ];

    mockSelectChainResults.push(mockData);

    const result = await getCheckinHistory();

    expect(result[0].name).toBe("Unknown");
    expect(result[0].email).toBe("");
  });
});

describe("checkIn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // checkIn now does a profile lookup to verify org membership.
    mockFindFirstProfile.mockResolvedValue({ id: "user-1" });
    // checkIn uses `.returning(...)` — return a fake inserted row.
    mockInsertValues.mockResolvedValue([{ id: "checkin-new-1", checkedInAt: "2026-05-22T10:00:00Z" }]);
  });

  it("inserts checkin with type and notes, then invalidates cache", async () => {
    const result = await checkIn("user-1", "placement", "Placing shelter");

    expect(result).toEqual({
      success: true,
      data: { checkinId: "checkin-new-1", checkedInAt: "2026-05-22T10:00:00Z" },
    });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        type: "placement",
        notes: "Placing shelter",
      }),
    );
    expect(invalidate.adminCheckin).toHaveBeenCalled();
  });

  it("defaults type to general when empty string", async () => {
    await checkIn("user-1", "", "");

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        type: "general",
        notes: null,
      }),
    );
  });

  it("returns error when insert throws", async () => {
    mockInsertValues.mockRejectedValueOnce(new Error("Insert failed"));

    const result = await checkIn("user-1", "general", "");

    expect(result).toEqual({ success: false, error: "Insert failed" });
    expect(invalidate.adminCheckin).not.toHaveBeenCalled();
  });

  it("returns ValidationError when type is not in CHECKIN_TYPES", async () => {
    const result = await checkIn("user-1", "not-a-real-type", "");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invalid check-in type");
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminCheckin).not.toHaveBeenCalled();
  });

  it("returns NotFoundError when userId does not belong to current org", async () => {
    mockFindFirstProfile.mockResolvedValueOnce(null);

    const result = await checkIn("cross-org-user", "general", "");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Member");
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminCheckin).not.toHaveBeenCalled();
  });
});

describe("checkOut", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    // checkOut now does a findFirst lookup first to resolve the userId.
    mockFindFirst.mockResolvedValue({ userId: "user-1" });
  });

  it("updates checkedOutAt and invalidates cache", async () => {
    const result = await checkOut("checkin-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.adminCheckin).toHaveBeenCalled();
  });

  it("returns error when update throws", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("Update failed"));

    const result = await checkOut("checkin-1");

    expect(result).toEqual({ success: false, error: "Update failed" });
    expect(invalidate.adminCheckin).not.toHaveBeenCalled();
  });

  it("returns NotFoundError when findFirst returns null (stale or cross-org id)", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await checkOut("nonexistent-id");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Check-in");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(invalidate.adminCheckin).not.toHaveBeenCalled();
  });
});
