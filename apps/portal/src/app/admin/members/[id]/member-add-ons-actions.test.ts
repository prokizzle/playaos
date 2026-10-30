import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-profile-1",
    userId: "admin-profile-1",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-profile-1",
    userId: "admin-profile-1",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: vi.fn(),
}));

// Drizzle mock helpers. Three distinct chains are exercised:
//   1. dbAdmin.select({...}).from(addOns).where(...).limit(1) — addOn lookup.
//   2. dbAdmin.select({...}).from(profiles).where(...).limit(1) — member lookup.
//   3. dbAdmin.insert(memberAddOns).values(...).onConflictDoUpdate({...}) — upsert.
// The select queue is consumed in call order, so tests must push results in
// the same order the action runs them (addOn first, then member).
type SelectRow = Record<string, unknown>;
const mockSelectQueue: SelectRow[][] = [];
const mockInsertValues = vi.fn();
const mockOnConflictDoUpdate = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(mockSelectQueue.shift() ?? []),
        }),
      }),
    }),
    insert: () => ({
      values: (insertArg: unknown) => {
        mockInsertValues(insertArg);
        return {
          onConflictDoUpdate: (conflictArg: unknown) => {
            mockOnConflictDoUpdate(conflictArg);
            return Promise.resolve(undefined);
          },
        };
      },
    }),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  addOns: { id: "addOns.id", orgId: "addOns.orgId", year: "addOns.year" },
  memberAddOns: {
    orgId: "memberAddOns.orgId",
    memberId: "memberAddOns.memberId",
    addOnId: "memberAddOns.addOnId",
    eventId: "memberAddOns.eventId",
    year: "memberAddOns.year",
    purchasedAt: "memberAddOns.purchasedAt",
  },
  profiles: { id: "profiles.id", orgId: "profiles.orgId" },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberPayDues: vi.fn(),
    adminProfiles: vi.fn(),
    adminMemberDetail: vi.fn(),
  },
}));

import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { setMemberAddOnAttestation } from "./member-add-ons-actions";

const FINANCE_ERROR_MESSAGE = "Finance role required.";
const NOT_FOUND_MESSAGE = "Add-on not found.";
const MEMBER_NOT_FOUND_MESSAGE = "Member not found.";

describe("setMemberAddOnAttestation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectQueue.length = 0;
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await setMemberAddOnAttestation("member-1", "add-on-1", "purchased");

    expect(result.success).toBe(false);
    expect(result.error).toBe(FINANCE_ERROR_MESSAGE);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockOnConflictDoUpdate).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
    expect(invalidate.adminMemberDetail).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "setMemberAddOnAttestation",
    });
  });

  it("rejects cross-org add-on (lookup returns nothing) and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(true);
    // Empty select result simulates an addOn that doesn't belong to caller's org.
    mockSelectQueue.push([]);

    const result = await setMemberAddOnAttestation("member-1", "add-on-other-org", "purchased");

    expect(result.success).toBe(false);
    expect(result.error).toBe(NOT_FOUND_MESSAGE);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockOnConflictDoUpdate).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
    expect(invalidate.adminMemberDetail).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "setMemberAddOnAttestation",
    });
  });

  it("rejects cross-org member (member lookup returns nothing) and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(true);
    // AddOn lookup succeeds (belongs to caller's org), but member lookup is
    // empty — simulates a memberId from a different org.
    mockSelectQueue.push([{ id: "add-on-1", year: 2027 }]);
    mockSelectQueue.push([]);

    const result = await setMemberAddOnAttestation("member-other-org", "add-on-1", "purchased");

    expect(result.success).toBe(false);
    expect(result.error).toBe(MEMBER_NOT_FOUND_MESSAGE);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockOnConflictDoUpdate).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
    expect(invalidate.adminMemberDetail).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: MEMBER_NOT_FOUND_MESSAGE }), {
      action: "setMemberAddOnAttestation",
    });
  });

  it("mark-purchased on absent row upserts with correct fields and invalidates", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(true);
    mockSelectQueue.push([{ id: "add-on-1", year: 2027 }]);
    mockSelectQueue.push([{ id: "member-1" }]);

    const result = await setMemberAddOnAttestation("member-1", "add-on-1", "purchased");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        memberId: "member-1",
        addOnId: "add-on-1",
        year: 2027,
        status: "purchased",
        source: "admin_attestation",
        attestedBy: "admin-profile-1",
        refundedAt: null,
      }),
    );
    const insertArg = mockInsertValues.mock.calls[0]?.[0] as { purchasedAt: unknown };
    // purchasedAt is a sql NOW() tag in the purchased branch, not a literal null.
    expect(insertArg.purchasedAt).not.toBeNull();

    const conflictArg = mockOnConflictDoUpdate.mock.calls[0]?.[0] as {
      target: unknown[];
      targetWhere: unknown;
      set: Record<string, unknown>;
    };
    expect(conflictArg.target).toEqual([
      "memberAddOns.orgId",
      "memberAddOns.memberId",
      "memberAddOns.addOnId",
      "memberAddOns.year",
    ]);
    expect(conflictArg.targetWhere).toBeDefined();
    expect(conflictArg.set).toMatchObject({
      status: "purchased",
      source: "admin_attestation",
      attestedBy: "admin-profile-1",
    });

    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminMemberDetail).toHaveBeenCalledWith("member-1");
    expect(logError).not.toHaveBeenCalled();
  });

  it("mark-refunded transitions status, sets refundedAt, and preserves purchasedAt via COALESCE", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(true);
    mockSelectQueue.push([{ id: "add-on-1", year: 2027 }]);
    mockSelectQueue.push([{ id: "member-1" }]);

    const result = await setMemberAddOnAttestation("member-1", "add-on-1", "refunded");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "refunded",
        source: "admin_attestation",
        attestedBy: "admin-profile-1",
        purchasedAt: null,
      }),
    );
    const insertArg = mockInsertValues.mock.calls[0]?.[0] as { refundedAt: unknown };
    expect(insertArg.refundedAt).not.toBeNull();

    const conflictArg = mockOnConflictDoUpdate.mock.calls[0]?.[0] as {
      set: Record<string, unknown>;
    };
    // On refund, status flips, refundedAt is set, purchasedAt is preserved via
    // COALESCE(existing, NOW()) so the original purchase timestamp survives.
    expect(conflictArg.set.status).toBe("refunded");
    expect(conflictArg.set.refundedAt).toBeDefined();
    expect(conflictArg.set.purchasedAt).toBeDefined();
    // purchasedAt in the SET clause must NOT be a plain null literal — it's a
    // COALESCE sql expression that preserves the existing value.
    expect(conflictArg.set.purchasedAt).not.toBeNull();

    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminMemberDetail).toHaveBeenCalledWith("member-1");
  });
});
