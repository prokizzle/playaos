import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockSheltersFindFirst,
  mockUpdateSet,
  mockCalculateMemberFees,
  mockUpdateMemberFees,
  mockLogError,
  mockInvalidate,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockSheltersFindFirst: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockCalculateMemberFees: vi.fn(),
  mockUpdateMemberFees: vi.fn(),
  mockLogError: vi.fn(),
  mockInvalidate: { adminShelters: vi.fn(), adminMemberDetail: vi.fn() },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/db/schema", () => ({
  feeAssignments: {},
  shelterAssignments: {},
  shelters: { id: "shelters.id", orgId: "shelters.orgId" },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { shelters: { findFirst: mockSheltersFindFirst } },
    update: () => ({
      set: (values: unknown) => {
        mockUpdateSet(values);
        return { where: () => Promise.resolve(undefined) };
      },
    }),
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
  shouldMigrateRvAddonFeeOnOwnershipTransfer: vi.fn(),
}));

vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: mockCalculateMemberFees,
  updateMemberFees: mockUpdateMemberFees,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: mockInvalidate }));

vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ConflictError: class ConflictError extends Error {},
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

import { updateShelter } from "./actions";

describe("updateShelter — RV amperage fee sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockCalculateMemberFees.mockResolvedValue({ feeTierId: "tier-50amp", discountCodeId: null });
    mockUpdateMemberFees.mockResolvedValue(undefined);
  });

  it("syncs the fee and reports success when amperage changes on an RV shelter", async () => {
    mockSheltersFindFirst
      .mockResolvedValueOnce({ shelterType: "rv" })
      .mockResolvedValueOnce({ ownerUserId: "owner-1", rvDuesPayerUserId: null });

    const result = await updateShelter("shelter-1", { rv_amperage: 50 });

    expect(result).toEqual({ success: true, data: { feeSyncMessage: "RV amperage fee synced." } });
    expect(mockCalculateMemberFees).toHaveBeenCalledWith("owner-1", "rv", 50, null, undefined, { orgId: "org-1" });
    expect(mockUpdateMemberFees).toHaveBeenCalledWith("owner-1", "tier-50amp", null, "addon", { orgId: "org-1" });
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("owner-1");
  });

  it("syncs the RV addon fee to rv_dues_payer_user_id when it differs from the owner", async () => {
    mockSheltersFindFirst
      .mockResolvedValueOnce({ shelterType: "rv" })
      .mockResolvedValueOnce({ ownerUserId: "owner-1", rvDuesPayerUserId: "payer-2" });

    const result = await updateShelter("shelter-1", { rv_amperage: 50 });

    expect(result).toEqual({ success: true, data: { feeSyncMessage: "RV amperage fee synced." } });
    expect(mockCalculateMemberFees).toHaveBeenCalledWith("payer-2", "rv", 50, null, undefined, { orgId: "org-1" });
    expect(mockUpdateMemberFees).toHaveBeenCalledWith("payer-2", "tier-50amp", null, "addon", { orgId: "org-1" });
    expect(mockInvalidate.adminMemberDetail).toHaveBeenCalledWith("payer-2");
  });

  it("reports a failure message but still succeeds overall when the fee sync throws", async () => {
    mockSheltersFindFirst
      .mockResolvedValueOnce({ shelterType: "rv" })
      .mockResolvedValueOnce({ ownerUserId: "owner-1", rvDuesPayerUserId: null });
    mockCalculateMemberFees.mockRejectedValue(new Error("fee tier lookup failed"));

    const result = await updateShelter("shelter-1", { rv_amperage: 50 });

    expect(result).toEqual({
      success: true,
      data: { feeSyncMessage: "Shelter saved, but the RV amperage fee failed to sync — check the member's fee tier." },
    });
    expect(mockLogError).toHaveBeenCalled();
    expect(mockInvalidate.adminMemberDetail).not.toHaveBeenCalled();
  });

  it("skips the fee sync entirely for a non-RV shelter type", async () => {
    mockSheltersFindFirst
      .mockResolvedValueOnce({ shelterType: "tent" })
      .mockResolvedValueOnce({ ownerUserId: "owner-1", rvDuesPayerUserId: null });

    const result = await updateShelter("shelter-1", { name: "New name" });

    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
  });

  it("skips the fee sync when amperage is not part of the update", async () => {
    mockSheltersFindFirst
      .mockResolvedValueOnce({ shelterType: "rv" })
      .mockResolvedValueOnce({ ownerUserId: "owner-1", rvDuesPayerUserId: null });

    const result = await updateShelter("shelter-1", { name: "New name" });

    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
  });

  it("skips the fee sync when the submitted amperage matches the shelter's current amperage", async () => {
    mockSheltersFindFirst
      .mockResolvedValueOnce({ shelterType: "rv", rvAmperage: 50 })
      .mockResolvedValueOnce({ ownerUserId: "owner-1", rvDuesPayerUserId: null });

    const result = await updateShelter("shelter-1", { name: "New name", rv_amperage: 50 });

    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
  });

  it("skips the fee sync when the shelter has no owner", async () => {
    mockSheltersFindFirst
      .mockResolvedValueOnce({ shelterType: "rv" })
      .mockResolvedValueOnce({ ownerUserId: null, rvDuesPayerUserId: null });

    const result = await updateShelter("shelter-1", { rv_amperage: 50 });

    expect(result).toEqual({ success: true, data: { feeSyncMessage: undefined } });
    expect(mockCalculateMemberFees).not.toHaveBeenCalled();
  });
});
