import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOperationsScope,
  mockSheltersFindFirst,
  mockUpdateSet,
  mockSelectFor,
  mockLockedShelter,
  mockCalculateMemberFees,
  mockApplyUserFeeAssignment,
  mockLogError,
  mockInvalidate,
  table,
} = vi.hoisted(() => {
  /** A table whose every column is `${name}.${column}`, tagged with `__name`. */
  const table = (name: string) =>
    new Proxy({ __name: name } as Record<string, string>, {
      get: (target, col: string) => (col in target ? target[col] : `${name}.${String(col)}`),
    });
  return {
    mockRequireOperationsScope: vi.fn(),
    mockSheltersFindFirst: vi.fn(),
    mockUpdateSet: vi.fn(),
    mockSelectFor: vi.fn(),
    mockLockedShelter: vi.fn(),
    mockCalculateMemberFees: vi.fn(),
    mockApplyUserFeeAssignment: vi.fn(),
    mockLogError: vi.fn(),
    mockInvalidate: { adminShelters: vi.fn(), adminMemberDetail: vi.fn() },
    table,
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operations-event-scope", () => ({ requireOperationsScope: mockRequireOperationsScope }));

vi.mock("@playa-os/db/schema", () => ({
  feeAssignments: table("feeAssignments"),
  profiles: table("profiles"),
  shelterAssignments: table("shelterAssignments"),
  shelters: table("shelters"),
}));

/** The update's transaction: `select … for update` records the locked table, then returns its row. */
function makeTx() {
  const tx = {
    select: () => ({
      from: (from: { __name: string }) => {
        const chain = {
          where: () => chain,
          for: (mode: string) => {
            mockSelectFor(from.__name, mode);
            return Promise.resolve(from.__name === "shelters" ? [mockLockedShelter()] : [{ id: "profile" }]);
          },
        };
        return chain;
      },
    }),
    update: () => ({
      set: (values: unknown) => {
        mockUpdateSet(values);
        return { where: () => Promise.resolve(undefined) };
      },
    }),
    transaction: (fn: (savepoint: unknown) => Promise<unknown>) => fn(tx),
  };
  return tx;
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { shelters: { findFirst: mockSheltersFindFirst } },
    transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(makeTx()),
  },
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {},
  identifyFromDb: vi.fn(),
  track: vi.fn(() => Promise.resolve()),
}));

vi.mock("@playa-os/portal-data/contracts/shelters", () => ({
  assertValidAssignmentTransition: vi.fn(),
  assertValidMapCoordinates: vi.fn(),
  assertValidShelterUpdate: vi.fn(),
  isDimensionedType: (type: string) => type === "shiftpod" || type === "hexayurt" || type === "other",
  isRvType: (type: string) => type === "rv" || type === "trailer",
  resolveRvAddonFeePayerUserId: (ownerUserId: string | null, rvDuesPayerUserId: string | null) =>
    rvDuesPayerUserId ?? ownerUserId,
}));

vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: mockCalculateMemberFees,
  applyUserFeeAssignment: mockApplyUserFeeAssignment,
}));

vi.mock("@playa-os/portal-data/shelters/admin-operations", () => ({ applyAdminShelterOperation: vi.fn() }));
vi.mock("@playa-os/portal-data/shelters/owner", () => ({ OwnerShelterError: class extends Error {} }));
vi.mock("@playa-os/portal-data/shelters/event-eligibility", () => ({ hasEventShelterEligibility: vi.fn() }));
// playa-0i3qp.11.2.33 PR3 lock helpers: org KEY SHARE, the event's archived check.
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: vi.fn() }));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: mockInvalidate }));

vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ConflictError: class ConflictError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  NotFoundError: class NotFoundError extends Error {
    constructor(resource: string, id?: string) {
      super(id ? `${resource} not found: ${id}` : `${resource} not found`);
    }
  },
  ValidationError: class ValidationError extends Error {},
}));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mockLogError }));

import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare } from "@playa-os/portal-data/participation/org-lock";
import { FeeTierNotFoundError } from "@playa-os/portal-data/services/fee-scope";

import { updateShelter } from "./actions";

const TOKEN = "annual:2026";
const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const EVENT_A_SCOPE = {
  orgId: "org-1",
  profileId: "admin-1",
  scope: { kind: "event", year: 2026, event: { id: EVENT_A, status: "published" } },
};
const SYNCED = "RV amperage fee synced.";
const FAILED = "Shelter saved, but the RV amperage fee failed to sync — check the member's fee tier.";

function rvShelter(overrides: Record<string, unknown> = {}) {
  return {
    shelterType: "rv",
    rvAmperage: 30,
    ownerUserId: "owner-1",
    rvDuesPayerUserId: null,
    eventId: null,
    year: 2026,
    ...overrides,
  };
}

describe("updateShelter — RV amperage fee sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOperationsScope.mockReset().mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-1",
      scope: { kind: "annual", year: 2026 },
    });
    mockSheltersFindFirst.mockReset().mockResolvedValue(rvShelter());
    mockLockedShelter.mockReset().mockReturnValue({ ownerUserId: "owner-1", rvDuesPayerUserId: null, rvAmperage: 30 });
    mockCalculateMemberFees.mockReset().mockResolvedValue({ feeTierId: "tier-50amp", discountCodeId: null });
    mockApplyUserFeeAssignment.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("re-tiers an annual RV in the scope year, not the clock year", async () => {
    // Arrange: the clock says 2031; the rendered scope is 2026.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: SYNCED } });
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ rvAmperage: 50 }));
    expect(mockCalculateMemberFees).toHaveBeenCalledWith("owner-1", "rv", 50, null, undefined, {
      orgId: "org-1",
      scope: { year: 2026 },
      // The tier lookups share the update transaction (no second pooled connection).
      client: expect.anything(),
    });
    expect(mockApplyUserFeeAssignment).toHaveBeenCalledWith(
      expect.anything(),
      "owner-1",
      "tier-50amp",
      null,
      "addon",
      "org-1",
      { year: 2026 },
    );
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("owner-1");
  });

  it("locks the payer's profile FOR NO KEY UPDATE before the shelter (the shared operation's lock order)", async () => {
    // Act
    await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert: NO KEY UPDATE lets a concurrent fee INSERT for this payer take its FK KEY SHARE.
    expect(mockSelectFor.mock.calls).toEqual([
      ["profiles", "no key update"],
      ["shelters", "update"],
    ]);
  });

  it("takes the org before the payer's profile when it will write a fee", async () => {
    // Act
    await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert: the fee insert references the org, so the org comes first (event-row-lock-order.md).
    const org = vi.mocked(lockOrgKeyShare).mock.invocationCallOrder[0] ?? Infinity;
    const profile = mockSelectFor.mock.invocationCallOrder[0] ?? -Infinity;
    expect(org).toBeLessThan(profile);
  });

  it("refuses an event archived after the scope check, after the shelter lock and before any write", async () => {
    // Arrange
    vi.mocked(assertEventWritable).mockRejectedValueOnce(new Error("This event is archived and read-only"));

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: false, error: "This event is archived and read-only" });
    expect(mockSelectFor.mock.calls.at(-1)).toEqual(["shelters", "update"]);
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("refuses an amperage edit when an owner was assigned after a load that had no payer", async () => {
    // Arrange: the load shows no owner, so no fee is precomputed; a transfer then lands.
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ ownerUserId: null }));
    mockLockedShelter.mockReturnValue({ ownerUserId: "owner-2", rvDuesPayerUserId: null, rvAmperage: 30 });

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toMatchObject({ success: false, error: "Shelter changed; reload and retry" });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("refuses a resubmitted amperage when a member edit changed it since the load", async () => {
    // Arrange: the admin loaded 30A and submits 30A unchanged; the owner's own edit then commits 50A and
    // its 50A fee. Writing 30A back without a fee sync would leave 30A stored against a 50A fee.
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ rvAmperage: 30 }));
    mockLockedShelter.mockReturnValue({ ownerUserId: "owner-1", rvDuesPayerUserId: null, rvAmperage: 50 });

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { name: "New name", rv_amperage: 30 });

    // Assert
    expect(result).toMatchObject({ success: false, error: "Shelter changed; reload and retry" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("refuses a cleared amperage when a member edit changed it since the load", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ rvAmperage: 30 }));
    mockLockedShelter.mockReturnValue({ ownerUserId: "owner-1", rvDuesPayerUserId: null, rvAmperage: 50 });

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: null });

    // Assert
    expect(result).toMatchObject({ success: false, error: "Shelter changed; reload and retry" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("saves an edit that does not submit an amperage even when the stored amperage moved", async () => {
    // Arrange: nothing amperage-related is written, so a concurrent amperage change is not overwritten.
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ rvAmperage: 30 }));
    mockLockedShelter.mockReturnValue({ ownerUserId: "owner-1", rvDuesPayerUserId: null, rvAmperage: 50 });

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { name: "New name" });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockUpdateSet).toHaveBeenCalled();
  });

  it("bills rv_dues_payer_user_id when it differs from the owner", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ rvDuesPayerUserId: "payer-2" }));
    mockLockedShelter.mockReturnValue({ ownerUserId: "owner-1", rvDuesPayerUserId: "payer-2", rvAmperage: 30 });

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: SYNCED } });
    expect(mockCalculateMemberFees).toHaveBeenCalledWith("payer-2", "rv", 50, null, undefined, {
      orgId: "org-1",
      scope: { year: 2026 },
      // The tier lookups share the update transaction (no second pooled connection).
      client: expect.anything(),
    });
    expect(mockApplyUserFeeAssignment).toHaveBeenCalledWith(
      expect.anything(),
      "payer-2",
      "tier-50amp",
      null,
      "addon",
      "org-1",
      { year: 2026 },
    );
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("payer-2");
  });

  it("re-tiers an event RV shelter's fee in the event scope (ADR-132)", async () => {
    // Arrange
    mockRequireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ shelterType: "trailer", eventId: EVENT_A, year: null }));

    // Act
    const result = await updateShelter(EVENT_A, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: SYNCED } });
    expect(mockCalculateMemberFees).toHaveBeenCalledWith("owner-1", "trailer", 50, null, undefined, {
      orgId: "org-1",
      scope: { year: 2026, eventId: EVENT_A },
      // The tier lookups share the update transaction (no second pooled connection).
      client: expect.anything(),
    });
    expect(mockApplyUserFeeAssignment).toHaveBeenCalledWith(
      expect.anything(),
      "owner-1",
      "tier-50amp",
      null,
      "addon",
      "org-1",
      { year: 2026, eventId: EVENT_A },
    );
  });

  it("aborts the whole update with the tier-naming message when the event has no RV tier", async () => {
    // Arrange
    mockRequireOperationsScope.mockResolvedValue(EVENT_A_SCOPE);
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ eventId: EVENT_A, year: null }));
    const missing = new FeeTierNotFoundError("rv_50amp", { year: null, eventId: EVENT_A }, "Burn 2026");
    mockCalculateMemberFees.mockRejectedValue(missing);

    // Act
    const result = await updateShelter(EVENT_A, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: false, error: missing.message });
    expect(missing.message).toMatch(/"rv_50amp".*RV 50 amp add-on.*Burn 2026/);
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("aborts the whole update when the annual year has no RV tier, naming the year", async () => {
    // Arrange
    mockCalculateMemberFees.mockRejectedValue(new FeeTierNotFoundError("rv_50amp", { year: 2026 }));

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toMatchObject({ success: false, error: expect.stringContaining("the 2026 camp year") });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("keeps the shelter edit and reports a failed sync when the fee write fails (e.g. payer not in the event)", async () => {
    // Arrange
    mockApplyUserFeeAssignment.mockRejectedValue(new Error("fee_assignments_event_participant_fkey"));

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: FAILED } });
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ rvAmperage: 50 }));
    expect(mockLogError).toHaveBeenCalled();
    expect(mockInvalidate.adminMemberDetail).not.toHaveBeenCalled();
  });

  it("refuses a stale payer under the shelter lock", async () => {
    // Arrange
    mockLockedShelter.mockReturnValue({ ownerUserId: "owner-1", rvDuesPayerUserId: "payer-9", rvAmperage: 30 });

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: false, error: "Shelter changed; reload and retry" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockApplyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("skips the fee sync entirely for a non-RV shelter type", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ shelterType: "tent", rvAmperage: null }));

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { name: "New name" });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
    expect(mockSelectFor.mock.calls).toEqual([["shelters", "update"]]);
  });

  it("skips the fee sync when amperage is not part of the update", async () => {
    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { name: "New name" });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
  });

  it("skips the fee sync when the submitted amperage matches the shelter's current amperage", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ rvAmperage: 50 }));
    mockLockedShelter.mockReturnValue({ ownerUserId: "owner-1", rvDuesPayerUserId: null, rvAmperage: 50 });

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { name: "New name", rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
  });

  it("skips the fee sync when the shelter has no owner", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ ownerUserId: null }));
    mockLockedShelter.mockReturnValue({ ownerUserId: null, rvDuesPayerUserId: null, rvAmperage: 30 });

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
  });

  it("refuses an annual shelter of another year as not found", async () => {
    // Arrange
    mockSheltersFindFirst.mockResolvedValue(rvShelter({ year: 2025 }));

    // Act
    const result = await updateShelter(TOKEN, "shelter-1", { rv_amperage: 50 });

    // Assert
    expect(result).toEqual({ success: false, error: "Shelter not found" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });
});
