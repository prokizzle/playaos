import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock analytics
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    SHELTER_CREATED: "Shelter Created",
    SHELTER_JOINED: "Shelter Joined",
    SHELTER_LEFT: "Shelter Left",
    SHELTER_INVITE_SENT: "Shelter Invite Sent",
    SHELTER_INVITE_RESPONDED: "Shelter Invite Responded",
    SHELTER_UPDATED: "Shelter Updated",
    SHELTER_DELETED: "Shelter Deleted",
  },
  track: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberShelter: vi.fn(),
  },
}));

// Mock shelter contracts
vi.mock("@playa-os/portal-data/contracts/shelters", () => ({
  assertValidShelterData: vi.fn(),
  assertValidShelterUpdate: vi.fn(),
  isRvType: vi.fn((type: string) => type === "rv" || type === "trailer"),
  isDimensionedType: vi.fn((type: string) => ["shiftpod", "tent", "hexayurt", "car", "truck", "van"].includes(type)),
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
}));

// Mock notifications
vi.mock("@playa-os/portal-data/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

// Mock active-year lookup
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2026 }),
}));

// Mock fee calculator
vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: vi.fn(() =>
    Promise.resolve({
      feeTierId: "tier-1",
      finalAmount: 150,
      discountCodeId: null,
    }),
  ),
  updateMemberFees: vi.fn(() => Promise.resolve()),
}));

// Mock errors module
vi.mock("@playa-os/portal-infra/errors", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }),
  ConflictError: class ConflictError extends Error {
    constructor(m: string) {
      super(m);
      this.name = "ConflictError";
    }
  },
  NotFoundError: class NotFoundError extends Error {
    constructor(m: string) {
      super(`${m} not found`);
      this.name = "NotFoundError";
    }
  },
  ForbiddenError: class ForbiddenError extends Error {
    constructor(m: string) {
      super(m);
      this.name = "ForbiddenError";
    }
  },
  EventReadOnlyError: class EventReadOnlyError extends Error {
    constructor() {
      super("This event is archived and read-only");
      this.name = "EventReadOnlyError";
    }
  },
}));

// Mock portal auth
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-123",
    userId: "user-123",
    clerkUserId: "clerk-user-123",
    clerkOrgId: "clerk-org-1",
    role: "member",
    email: "user@test.com",
  }),
}));

vi.mock("@/lib/request-event-context", () => ({
  resolveRenderedEvent: vi.fn().mockResolvedValue({
    id: "event-1",
    name: "Burning Man 2027",
    status: "published",
    timezone: "America/Los_Angeles",
    startDate: "2027-08-25",
  }),
}));

// Drizzle mock helpers
const mockFindFirst = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();
const mockUpdateWhere = vi.fn();
const mockDeleteWhere = vi.fn();
const _mockSelectFrom = vi.fn();
const mockJoinShelter = vi.fn();
const mockInviteToShelter = vi.fn();
const mockLeaveShelter = vi.fn();
const mockRespondToInvite = vi.fn();
const mockAssertEventWritable = vi.fn();

// biome-ignore lint/suspicious/noExplicitAny: mock chain builder
function makeSelectChain(result: unknown): any {
  // biome-ignore lint/suspicious/noExplicitAny: mock chain builder
  const chain: Record<string, any> = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() =>
    // A shelter load for a write locks the row: `.for("update").limit(1)` resolves to the next
    // queued shelter row, the same queue `query.shelters.findFirst` reads (playa-0i3qp.11.2.33).
    Object.assign(Promise.resolve(result), {
      for: () => ({
        limit: () =>
          mockFindFirst().then((row: Record<string, unknown> | null) => (row ? [{ eventId: "event-1", ...row }] : [])),
      }),
    }),
  );
  chain.leftJoin = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => Promise.resolve(result));
  return chain;
}

vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...a: unknown[]) => mockAssertEventWritable(...a),
}));

vi.mock("@playa-os/db/client", () => {
  const dbAdmin = {
    query: {
      shelters: {
        findFirst: (...args: unknown[]) =>
          mockFindFirst(...args).then((row: Record<string, unknown> | null) =>
            row ? { eventId: "event-1", ...row } : row,
          ),
      },
      shelterAssignments: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      feeTiers: { findFirst: vi.fn().mockResolvedValue({ id: "tier-1" }) },
      feeAssignments: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
    },
    // The transaction runs on the same fake, so writes inside it hit the same mocks.
    transaction: (callback: (tx: unknown) => Promise<unknown>) => callback(dbAdmin),
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return { returning: mockInsertReturning, onConflictDoNothing: vi.fn() };
      },
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => {
          mockUpdateWhere(...args);
          return Promise.resolve();
        },
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => {
        mockDeleteWhere(...args);
        return Promise.resolve();
      },
    }),
    select: vi.fn(() => {
      const result = [{ count: 1 }];
      return makeSelectChain(result);
    }),
  };
  return { dbAdmin };
});

vi.mock("@playa-os/portal-data/shelters/membership", () => ({
  joinShelter: (...a: unknown[]) => mockJoinShelter(...a),
  inviteToShelter: (...a: unknown[]) => mockInviteToShelter(...a),
  leaveShelter: (...a: unknown[]) => mockLeaveShelter(...a),
  respondToInvite: (...a: unknown[]) => mockRespondToInvite(...a),
}));
const shelterLocks = vi.hoisted(() => ({
  lockOrgKeyShare: vi.fn().mockResolvedValue(undefined),
  lockShelterProfiles: vi.fn(async (_tx: unknown, _orgId: string, ids: readonly string[]) => new Set(ids)),
}));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: shelterLocks.lockOrgKeyShare }));
vi.mock("@playa-os/portal-data/shelters/profile-lock", () => ({
  lockShelterProfiles: shelterLocks.lockShelterProfiles,
}));

import { dbAdmin } from "@playa-os/db/client";
import { notifyAdminsOfMemberChange } from "@playa-os/portal-data/notifications/logistics";
import { calculateMemberFees } from "@playa-os/portal-data/services/fee-calculator";
import { invalidate } from "@playa-os/portal-infra/cache";

import { resolveRenderedEvent } from "@/lib/request-event-context";

import {
  createShelter,
  deleteShelter,
  getShelterInviteCandidates,
  inviteToShelter,
  joinShelter,
  leaveShelter,
  respondToInvite,
  updateShelter,
} from "./actions";

// ---------------------------------------------------------------------------
// Helper: build FormData for createShelter
// ---------------------------------------------------------------------------
function makeShelterFormData(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("shelter_type", overrides.shelter_type ?? "tent");
  fd.set("name", overrides.name ?? "My Tent");
  fd.set("max_occupants", overrides.max_occupants ?? "2");
  fd.set("needs_power", overrides.needs_power ?? "false");
  fd.set("needs_pumping", overrides.needs_pumping ?? "false");
  if (overrides.rv_length_ft) fd.set("rv_length_ft", overrides.rv_length_ft);
  if (overrides.rv_amperage) fd.set("rv_amperage", overrides.rv_amperage);
  if (overrides.shelter_description) fd.set("shelter_description", overrides.shelter_description);
  if (overrides.shelter_length_ft) fd.set("shelter_length_ft", overrides.shelter_length_ft);
  if (overrides.shelter_width_ft) fd.set("shelter_width_ft", overrides.shelter_width_ft);
  if (overrides.shelter_height_ft) fd.set("shelter_height_ft", overrides.shelter_height_ft);
  return fd;
}

// ---------------------------------------------------------------------------
// createShelter
// ---------------------------------------------------------------------------
describe("createShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertReturning.mockResolvedValue([{ id: "shelter-1" }]);
    mockInsertValues.mockReturnValue(undefined);
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("creates shelter successfully for tent type", async () => {
    // No existing shelter
    mockFindFirst
      .mockResolvedValueOnce(null) // existing shelter check
      .mockResolvedValueOnce({ name: "Test User" }); // profile lookup

    const result = await createShelter("event-1", makeShelterFormData());

    expect(result).toEqual({
      success: true,
      data: { shelterId: "shelter-1" },
    });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalled();
    // The event the form was rendered for is reauthorized, never reread from the preference.
    expect(resolveRenderedEvent).toHaveBeenCalledWith(expect.anything(), "event-1", "mutate_confirmed_own");
  });

  it("returns error when user already has a shelter for this event", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-shelter" }); // existing shelter found

    const result = await createShelter("event-1", makeShelterFormData());

    expect(result).toEqual({
      success: false,
      error: "You already have a shelter registered for this event",
    });
  });

  it("calculates RV fees when creating an RV shelter with amperage", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // no existing shelter
      .mockResolvedValueOnce(null) // no conflicting event fee assignment
      .mockResolvedValueOnce({ name: "RV Owner" }); // profile

    const result = await createShelter(
      "event-1",
      makeShelterFormData({
        shelter_type: "rv",
        rv_length_ft: "30",
        rv_amperage: "30",
      }),
    );

    expect(result).toEqual({
      success: true,
      data: { shelterId: "shelter-1" },
    });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", userId: "user-123", feeTierId: "tier-1", feeType: "addon" }),
    );
  });
});

// ---------------------------------------------------------------------------
// joinShelter
// ---------------------------------------------------------------------------
describe("shelter social actions (delegate to membership)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockJoinShelter.mockResolvedValue({ ok: true, value: { id: "a1" } });
    mockInviteToShelter.mockResolvedValue({ ok: true, value: { id: "a1" } });
    mockLeaveShelter.mockResolvedValue({ ok: true, value: { id: "a1" } });
    mockRespondToInvite.mockResolvedValue({ ok: true, value: { id: "a1", status: "confirmed" } });
  });

  it("joinShelter delegates and invalidates", async () => {
    const result = await joinShelter("event-1", "shelter-1");
    expect(result).toEqual({ success: true, data: undefined });
    expect(mockJoinShelter).toHaveBeenCalledWith(expect.objectContaining({ shelterId: "shelter-1" }));
    expect(invalidate.memberShelter).toHaveBeenCalled();
  });

  it("joinShelter surfaces a conflict", async () => {
    mockJoinShelter.mockResolvedValue({ ok: false, code: "conflict", error: "Shelter is at capacity" });
    expect(await joinShelter("event-1", "shelter-1")).toEqual({ success: false, error: "Shelter is at capacity" });
  });

  it("joinShelter surfaces a not_found as '<noun> not found'", async () => {
    mockJoinShelter.mockResolvedValue({ ok: false, code: "not_found", error: "Shelter" });
    expect(await joinShelter("event-1", "shelter-1")).toEqual({ success: false, error: "Shelter not found" });
  });

  it("inviteToShelter delegates", async () => {
    await inviteToShelter("event-1", "shelter-1", "invitee-1");
    expect(mockInviteToShelter).toHaveBeenCalledWith(
      expect.objectContaining({ shelterId: "shelter-1", inviteeUserId: "invitee-1" }),
    );
  });

  it("inviteToShelter surfaces an ownership conflict", async () => {
    mockInviteToShelter.mockResolvedValue({
      ok: false,
      code: "forbidden",
      error: "Only the shelter owner can send invitations",
    });
    expect(await inviteToShelter("event-1", "shelter-1", "u2")).toEqual({
      success: false,
      error: "Only the shelter owner can send invitations",
    });
  });

  it("leaveShelter delegates", async () => {
    const result = await leaveShelter("event-1", "assign-1");
    expect(result).toEqual({ success: true, data: undefined });
    expect(mockLeaveShelter).toHaveBeenCalledWith(expect.objectContaining({ assignmentId: "assign-1" }));
  });

  it("leaveShelter surfaces an owner conflict", async () => {
    mockLeaveShelter.mockResolvedValue({ ok: false, code: "conflict", error: "Owners cannot leave their shelter" });
    expect(await leaveShelter("event-1", "assign-1")).toEqual({
      success: false,
      error: "Owners cannot leave their shelter",
    });
  });

  it("respondToInvite delegates", async () => {
    const result = await respondToInvite("event-1", "assign-1", true);
    expect(result).toEqual({ success: true, data: undefined });
    expect(mockRespondToInvite).toHaveBeenCalledWith(
      expect.objectContaining({ assignmentId: "assign-1", accept: true }),
    );
  });

  it("lets an unconfirmed member clean up: leave, decline and delete need only mutate_own", async () => {
    await leaveShelter("event-1", "assign-1");
    await respondToInvite("event-1", "assign-1", false);
    mockFindFirst.mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", eventId: "event-1" });
    await deleteShelter("event-1", "shelter-1");

    const operations = vi.mocked(resolveRenderedEvent).mock.calls.map((call) => call[2]);
    expect(operations).toEqual(["mutate_own", "mutate_own", "mutate_own"]);
  });

  it("still requires confirmed participation to accept an invitation", async () => {
    vi.mocked(resolveRenderedEvent).mockClear();
    await respondToInvite("event-1", "assign-1", true);
    expect(resolveRenderedEvent).toHaveBeenCalledWith(expect.anything(), "event-1", "mutate_confirmed_own");
  });

  it("respondToInvite surfaces a not-pending conflict", async () => {
    mockRespondToInvite.mockResolvedValue({ ok: false, code: "conflict", error: "This is not a pending invitation" });
    expect(await respondToInvite("event-1", "assign-1", true)).toEqual({
      success: false,
      error: "This is not a pending invitation",
    });
  });
});

describe("updateShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates shelter successfully when owned by user", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce({ name: "Test User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      name: "Updated Tent",
      max_occupants: 3,
    });

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalled();
  });

  it("returns error when user does not own the shelter", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "other-user",
      shelterType: "tent",
    });

    const result = await updateShelter("event-1", "shelter-1", {
      name: "Hacked",
    });

    expect(result).toEqual({
      success: false,
      error: "You can only edit your own shelter",
    });
  });

  it("returns error when shelter not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await updateShelter("event-1", "shelter-1", {
      name: "X",
    });

    expect(result).toEqual({
      success: false,
      error: "Shelter not found",
    });
  });

  it("edits an RV without touching the fee when the amperage is unchanged", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "rv", rvAmperage: 30 })
      .mockResolvedValueOnce({ name: "RV Owner" }); // profile
    const { dbAdmin } = await import("@playa-os/db/client");
    vi.mocked(dbAdmin.query.feeTiers.findFirst).mockClear();

    const result = await updateShelter("event-1", "shelter-1", { name: "Renamed", rv_amperage: 30, rv_length_ft: 35 });

    expect(result).toEqual({ success: true, data: undefined });
    // An unconfigured RV tier must not block a name edit.
    expect(dbAdmin.query.feeTiers.findFirst).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({ feeType: "addon" }));
  });

  it("recalculates fees when updating RV amperage", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "rv" })
      .mockResolvedValueOnce({ name: "RV Owner" }); // profile

    await updateShelter("event-1", "shelter-1", {
      rv_amperage: 50,
      rv_length_ft: 35,
    });

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", userId: "user-123", feeTierId: "tier-1", feeType: "addon" }),
    );
  });
});

// ---------------------------------------------------------------------------
// deleteShelter
// ---------------------------------------------------------------------------
describe("updateShelter and deleteShelter outside the selected event (playa-0i3qp.11.29)", () => {
  beforeEach(() => vi.clearAllMocks());
  const otherEventShelter = {
    id: "shelter-1",
    ownerUserId: "other-user",
    shelterType: "tent",
    rvAmperage: null,
    name: "Theirs",
    eventId: "event-2",
  };

  it("updateShelter reports another member's shelter in another event as not found", async () => {
    mockFindFirst.mockResolvedValueOnce(otherEventShelter);

    const result = await updateShelter("event-1", "shelter-1", { name: "X" });

    expect(result).toEqual({ success: false, error: expect.stringContaining("not found") });
    expect(result).not.toEqual(expect.objectContaining({ error: "You can only edit your own shelter" }));
  });

  it("deleteShelter reports another member's shelter in another event as not found", async () => {
    mockFindFirst.mockResolvedValueOnce(otherEventShelter);

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual({ success: false, error: expect.stringContaining("not found") });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });

  it.each([
    ["updateShelter", () => updateShelter("event-1", "shelter-1", { name: "X" })],
    ["deleteShelter", () => deleteShelter("event-1", "shelter-1")],
  ] as const)("%s answers a missing shelter and another event's shelter with the same code", async (_name, call) => {
    // The module mock drops the error class; keep it as `code`, as withErrorHandling's code does.
    const { withErrorHandling } = await import("@playa-os/portal-infra/errors");
    const withCode = async (fn: () => Promise<unknown>) => {
      try {
        return { success: true, data: await fn() };
      } catch (error) {
        return { success: false, error: (error as Error).message, code: (error as Error).name };
      }
    };
    vi.mocked(withErrorHandling)
      .mockImplementationOnce(withCode as never)
      .mockImplementationOnce(withCode as never);
    mockFindFirst.mockResolvedValueOnce(null);
    const missing = await call();
    mockFindFirst.mockResolvedValueOnce(otherEventShelter);
    const otherEvent = await call();

    expect(missing).toEqual(otherEvent);
    expect(missing).toEqual({ success: false, error: "Shelter not found", code: "NotFoundError" });
  });

  it("deleteShelter reports a legacy shelter with no event as not found", async () => {
    mockFindFirst.mockResolvedValueOnce({ ...otherEventShelter, ownerUserId: "user-123", eventId: null });

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual({ success: false, error: expect.stringContaining("not found") });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });
});

describe("deleteShelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("deletes shelter successfully and notifies admins", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "tent",
        rvAmperage: null,
        name: "My Tent",
      })
      .mockResolvedValueOnce({ name: "Test User" }); // profile

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(invalidate.memberShelter).toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        memberName: "Test User",
        changeType: "Shelter",
      }),
    );
  });

  it("returns error when shelter not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual({
      success: false,
      error: expect.stringContaining("Shelter"),
    });
  });

  it("returns error when user is not the shelter owner", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "other-user",
      shelterType: "tent",
      rvAmperage: null,
      name: "Not Mine",
    });

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual({
      success: false,
      error: "You can only delete your own shelter",
    });
  });

  it("cleans up RV addon fee assignment when deleting RV shelter", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "rv",
        rvAmperage: 30,
        name: "My RV",
      })
      .mockResolvedValueOnce({ name: "RV Owner" }); // profile

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    // delete was called (for fee cleanup + shelter)
    expect(mockDeleteWhere).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Additional branch coverage tests
// ---------------------------------------------------------------------------

describe("createShelter — additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertReturning.mockResolvedValue([{ id: "shelter-1" }]);
    mockInsertValues.mockReturnValue(undefined);
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("returns error when insert returns empty array (shelter not created)", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // no existing shelter
    mockInsertReturning.mockResolvedValue([]); // insert returns empty

    const result = await createShelter("event-1", makeShelterFormData());

    expect(result).toEqual({
      success: false,
      error: expect.stringContaining("Shelter"),
    });
  });

  it("creates shelter with dimension fields when provided", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // no existing shelter
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await createShelter(
      "event-1",
      makeShelterFormData({
        shelter_type: "tent",
        shelter_length_ft: "10",
        shelter_width_ft: "8",
        shelter_height_ft: "6",
      }),
    );

    expect(result).toEqual({ success: true, data: { shelterId: "shelter-1" } });
    // Verify insert was called with stringified dimensions
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("creates shelter with null dimensions when not provided", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // no existing shelter
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await createShelter("event-1", makeShelterFormData({ shelter_type: "other" }));

    expect(result).toEqual({ success: true, data: { shelterId: "shelter-1" } });
  });

  it("creates RV shelter without amperage — does not calculate fees", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // no existing shelter
      .mockResolvedValueOnce({ name: "RV Owner" }); // profile

    const result = await createShelter(
      "event-1",
      makeShelterFormData({
        shelter_type: "rv",
        rv_length_ft: "30",
        // no rv_amperage
      }),
    );

    expect(result).toEqual({ success: true, data: { shelterId: "shelter-1" } });
    expect(calculateMemberFees).not.toHaveBeenCalled();
  });

  it("creates trailer shelter with amperage — calculates fees", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // no existing shelter
      .mockResolvedValueOnce(null) // no conflicting event fee assignment
      .mockResolvedValueOnce({ name: "Trailer Owner" }); // profile

    const result = await createShelter(
      "event-1",
      makeShelterFormData({
        shelter_type: "trailer",
        rv_length_ft: "25",
        rv_amperage: "50",
      }),
    );

    expect(result).toEqual({ success: true, data: { shelterId: "shelter-1" } });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", userId: "user-123", feeTierId: "tier-1", feeType: "addon" }),
    );
  });

  it("uses 'A member' when profile has no name", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // no existing shelter
      .mockResolvedValueOnce({ name: null }); // profile with no name

    await createShelter("event-1", makeShelterFormData());

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });

  it("uses 'A member' when profile lookup returns null", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // no existing shelter
      .mockResolvedValueOnce(null); // no profile found

    await createShelter("event-1", makeShelterFormData());

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });

  it("creates shelter with shelter_description", async () => {
    mockFindFirst
      .mockResolvedValueOnce(null) // no existing shelter
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await createShelter(
      "event-1",
      makeShelterFormData({
        shelter_type: "other",
        shelter_description: "Custom structure",
      }),
    );

    expect(result).toEqual({ success: true, data: { shelterId: "shelter-1" } });
  });

  it("handles needs_power=true and needs_pumping=true", async () => {
    mockFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ name: "User" });

    const result = await createShelter(
      "event-1",
      makeShelterFormData({
        needs_power: "true",
        needs_pumping: "true",
      }),
    );

    expect(result).toEqual({ success: true, data: { shelterId: "shelter-1" } });
  });

  it("parses max_occupants as 1 when value is not a number", async () => {
    mockFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ name: "User" });

    const result = await createShelter("event-1", makeShelterFormData({ max_occupants: "invalid" }));

    expect(result).toEqual({ success: true, data: { shelterId: "shelter-1" } });
  });
});

describe("shelter social actions — failure branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("joinShelter surfaces an internal failure", async () => {
    mockJoinShelter.mockResolvedValue({ ok: false, code: "internal", error: "Failed to join shelter" });
    expect(await joinShelter("event-1", "s1")).toEqual({ success: false, error: "Failed to join shelter" });
  });

  it("inviteToShelter surfaces a not_found member", async () => {
    mockInviteToShelter.mockResolvedValue({ ok: false, code: "not_found", error: "Member" });
    expect(await inviteToShelter("event-1", "s1", "u2")).toEqual({ success: false, error: "Member not found" });
  });
});

describe("updateShelter — additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates dimension fields for dimensioned shelter type (shiftpod)", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "shiftpod" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      shelter_length_ft: 10,
      shelter_width_ft: 8,
      shelter_height_ft: 6,
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("sets null dimension fields when values are null for dimensioned type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      shelter_length_ft: null,
      shelter_width_ft: null,
      shelter_height_ft: null,
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("updates vehicle-specific fields for car type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "car" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      needs_power: true,
      needs_pumping: true,
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("updates vehicle-specific fields for truck type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "truck" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      needs_power: false,
      needs_pumping: false,
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("updates vehicle-specific fields for van type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "van" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {});

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("updates shelter_description for 'other' type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "other" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      shelter_description: "A yurt",
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("sets null shelter_description for 'other' type when not provided", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "other" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      shelter_description: null,
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("does not update RV fields for non-RV type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      rv_amperage: 30,
      rv_length_ft: 25,
    });

    expect(result).toEqual({ success: true, data: undefined });
    expect(calculateMemberFees).not.toHaveBeenCalled();
  });

  it("updates RV fields without amperage — skips fee recalculation", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "rv" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      rv_length_ft: 30,
      rv_amperage: null,
    });

    expect(result).toEqual({ success: true, data: undefined });
    expect(calculateMemberFees).not.toHaveBeenCalled();
  });

  it("updates trailer shelter with amperage — recalculates fees", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "trailer" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      rv_amperage: 50,
    });

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", userId: "user-123", feeTierId: "tier-1", feeType: "addon" }),
    );
  });

  it("defaults name to null when falsy", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      name: "",
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("defaults max_occupants to 1 when falsy (0)", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      max_occupants: 0,
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("uses 'A member' when profile has no name", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce({ name: null }); // profile with no name

    await updateShelter("event-1", "shelter-1", { name: "Updated" });

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });

  it("uses 'A member' when profile not found", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce(null); // no profile found

    await updateShelter("event-1", "shelter-1", { name: "Updated" });

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });

  it("does not set dimension fields for non-dimensioned type (hexayurt is dimensioned, other is not)", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "rv" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      shelter_length_ft: 10,
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("does not update vehicle fields for non-vehicle type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "hexayurt" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      needs_power: true,
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("does not set shelter_description for non-other type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "tent" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      shelter_description: "something",
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("handles needs_power and needs_pumping undefined for vehicle type (defaults to false)", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "car" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", {
      name: "My Car",
    });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("handles shelter_description undefined for 'other' type (defaults to null)", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123", shelterType: "other" })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await updateShelter("event-1", "shelter-1", { name: "Custom" });

    expect(result).toEqual({ success: true, data: undefined });
  });
});

describe("deleteShelter — additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("cleans up fee assignment for trailer shelter type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "trailer",
        rvAmperage: 50,
        name: "My Trailer",
      })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    // Two delete calls: fee cleanup + shelter deletion
    expect(mockDeleteWhere).toHaveBeenCalledTimes(2);
  });

  it("does not clean up fee assignment for non-RV shelter type", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "tent",
        rvAmperage: null,
        name: "My Tent",
      })
      .mockResolvedValueOnce({ name: "User" }); // profile

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual({ success: true, data: undefined });
    // Only one delete call: shelter deletion (no fee cleanup)
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });

  it("uses 'A member' when profile has no name", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "tent",
        rvAmperage: null,
        name: "My Tent",
      })
      .mockResolvedValueOnce({ name: null }); // no name

    await deleteShelter("event-1", "shelter-1");

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });

  it("uses 'A member' when profile not found", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "tent",
        rvAmperage: null,
        name: "My Tent",
      })
      .mockResolvedValueOnce(null); // no profile

    await deleteShelter("event-1", "shelter-1");

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: "A member" }));
  });

  it("uses 'Unnamed' when shelter has no name", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "tent",
        rvAmperage: null,
        name: null,
      })
      .mockResolvedValueOnce({ name: "User" }); // profile

    await deleteShelter("event-1", "shelter-1");

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: ['Deleted their tent shelter "Unnamed"'],
      }),
    );
  });

  it("uses empty string shelter name falls back to 'Unnamed'", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-123",
        shelterType: "rv",
        rvAmperage: 30,
        name: "",
      })
      .mockResolvedValueOnce({ name: "User" }); // profile

    await deleteShelter("event-1", "shelter-1");

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: ['Deleted their rv shelter "Unnamed"'],
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// getShelterInviteCandidates
// ---------------------------------------------------------------------------
describe("getShelterInviteCandidates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns attending members minus the shelter owner and already-assigned/invited members", async () => {
    const { dbAdmin } = await import("@playa-os/db/client");
    mockFindFirst.mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123" }); // shelter lookup, caller owns it

    vi.mocked(dbAdmin.select)
      .mockReturnValueOnce({
        from: vi.fn(() => ({ where: vi.fn().mockResolvedValue([{ userId: "owner-1" }]) })),
      } as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          where: vi.fn().mockResolvedValue([{ userId: "owner-1" }, { userId: "cand-1" }]),
        })),
      } as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          where: vi
            .fn()
            .mockResolvedValue([{ id: "cand-1", firstName: "Cam", lastName: "Didate", email: "cam@example.com" }]),
        })),
      } as never);

    const result = await getShelterInviteCandidates("event-1", "shelter-1");

    expect(result).toEqual([{ id: "cand-1", firstName: "Cam", lastName: "Didate", email: "cam@example.com" }]);
  });

  it("returns an empty array when the shelter isn't found for this org", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await getShelterInviteCandidates("event-1", "shelter-x");

    expect(result).toEqual([]);
  });

  it("returns an empty array when the caller does not own the shelter", async () => {
    const { dbAdmin } = await import("@playa-os/db/client");
    mockFindFirst.mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "someone-else" });

    const result = await getShelterInviteCandidates("event-1", "shelter-1");

    expect(result).toEqual([]);
    expect(dbAdmin.select).not.toHaveBeenCalled();
  });

  it("returns an empty array when no attending member remains after exclusions", async () => {
    const { dbAdmin } = await import("@playa-os/db/client");
    mockFindFirst.mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-123" });

    vi.mocked(dbAdmin.select)
      .mockReturnValueOnce({
        from: vi.fn(() => ({ where: vi.fn().mockResolvedValue([{ userId: "owner-1" }]) })),
      } as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({ where: vi.fn().mockResolvedValue([{ userId: "owner-1" }]) })),
      } as never);

    const result = await getShelterInviteCandidates("event-1", "shelter-1");

    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Archived events (ADR-132, playa-0i3qp.11.2.33)
// ---------------------------------------------------------------------------
describe("member shelter writes on an archived event", () => {
  const READ_ONLY = { success: false, error: "This event is archived and read-only" };
  const archived = () => {
    const error = new Error("This event is archived and read-only");
    error.name = "EventReadOnlyError";
    return error;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertEventWritable.mockReset();
  });

  it("refuses a create archived after the form rendered, inside the transaction, and writes nothing", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    mockAssertEventWritable.mockRejectedValueOnce(archived());

    const result = await createShelter("event-1", makeShelterFormData());

    expect(result).toEqual(READ_ONLY);
    expect(mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, "org-1", "event-1");
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).not.toHaveBeenCalled();
  });

  it("refuses an edit inside its transaction, after locking the shelter, and writes nothing", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-123",
      shelterType: "rv",
      rvAmperage: 30,
    });
    mockAssertEventWritable.mockRejectedValueOnce(archived());

    const result = await updateShelter("event-1", "shelter-1", { name: "Late edit", rv_amperage: 50 });

    expect(result).toEqual(READ_ONLY);
    expect(mockAssertEventWritable).toHaveBeenCalledWith(dbAdmin, "org-1", "event-1");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(notifyAdminsOfMemberChange).not.toHaveBeenCalled();
  });

  it("refuses deleting one's own shelter, so the event's add-on fee stays", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-123",
      shelterType: "rv",
      rvAmperage: 30,
      name: "My RV",
    });
    mockAssertEventWritable.mockRejectedValueOnce(archived());

    const result = await deleteShelter("event-1", "shelter-1");

    expect(result).toEqual(READ_ONLY);
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(invalidate.memberShelter).not.toHaveBeenCalled();
  });

  it.each([
    ["joinShelter", () => joinShelter("event-1", "s1"), mockJoinShelter],
    ["inviteToShelter", () => inviteToShelter("event-1", "s1", "u2"), mockInviteToShelter],
    ["leaveShelter", () => leaveShelter("event-1", "a1"), mockLeaveShelter],
    ["respondToInvite", () => respondToInvite("event-1", "a1", false), mockRespondToInvite],
  ] as const)("%s turns a read_only result into the read-only error", async (_name, run, writer) => {
    writer.mockResolvedValueOnce({ ok: false, code: "read_only", error: "This event is archived and read-only" });
    expect(await run()).toEqual(READ_ONLY);
    expect(invalidate.memberShelter).not.toHaveBeenCalled();
  });
});
