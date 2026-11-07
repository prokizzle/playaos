import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockResolveRendered, mockGetRequestScope, mockDefinitionScope } = vi.hoisted(() => ({
  mockResolveRendered: vi.fn(),
  mockGetRequestScope: vi.fn(),
  mockDefinitionScope: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => {
  const ctx = {
    orgId: "org-1",
    profileId: "admin-profile-1",
    userId: "admin-profile-1",
    supabaseUserId: "sb-admin",
    role: "admin",
    email: "admin@test.com",
  };
  return { requireOrgContext: vi.fn().mockResolvedValue(ctx), requireAdminContext: vi.fn().mockResolvedValue(ctx) };
});

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: vi.fn(),
}));

vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: mockResolveRendered,
  getRequestEventScope: mockGetRequestScope,
}));

vi.mock("@playa-os/portal-data/dues/definition-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/dues/definition-scope")>();
  return { definitionScope: mockDefinitionScope, effectiveDefinitionsByName: actual.effectiveDefinitionsByName };
});

// Plain-object drizzle operators so tests can assert the exact where/target shapes.
vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ and: args }),
  eq: (column: unknown, value: unknown) => ({ eq: [column, value] }),
  isNull: (column: unknown) => ({ isNull: column }),
  isNotNull: (column: unknown) => ({ isNotNull: column }),
  sql: (strings: TemplateStringsArray) => ({ sql: strings.join("?") }),
}));

// Select chains: addOn lookup, member lookup, then (event path only) participation lookup.
// The queue is consumed in call order; each chain's where() argument is recorded.
type SelectRow = Record<string, unknown>;
const mockSelectQueue: SelectRow[][] = [];
const mockSelectWhere = vi.fn();
const mockInsertValues = vi.fn();
const mockOnConflictDoUpdate = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: (table: unknown) => ({
        where: (whereArg: unknown) => {
          mockSelectWhere(table, whereArg);
          return { limit: () => Promise.resolve(mockSelectQueue.shift() ?? []) };
        },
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
  addOns: {
    id: "addOns.id",
    orgId: "addOns.orgId",
    name: "addOns.name",
    eventId: "addOns.eventId",
    year: "addOns.year",
  },
  memberAddOns: {
    orgId: "memberAddOns.orgId",
    memberId: "memberAddOns.memberId",
    addOnId: "memberAddOns.addOnId",
    eventId: "memberAddOns.eventId",
    year: "memberAddOns.year",
    purchasedAt: "memberAddOns.purchasedAt",
  },
  profiles: { id: "profiles.id", orgId: "profiles.orgId" },
  eventParticipations: {
    orgId: "eventParticipations.orgId",
    eventId: "eventParticipations.eventId",
    profileId: "eventParticipations.profileId",
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberPayDues: vi.fn(),
    adminProfiles: vi.fn(),
    adminMemberDetail: vi.fn(),
  },
}));

import { addOns } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { setMemberAddOnAttestation } from "./member-add-ons-actions";

const ACTOR = { orgId: "org-1", profileId: "admin-profile-1", role: "admin" };
const ADMIN_CTX = {
  orgId: "org-1",
  profileId: "admin-profile-1",
  userId: "admin-profile-1",
  supabaseUserId: "sb-admin",
  role: "admin",
  email: "admin@test.com",
};
const MEMBER_CTX = {
  orgId: "org-1",
  profileId: "member-profile-1",
  userId: "member-profile-1",
  supabaseUserId: "sb-member",
  role: "member",
  email: "member@test.com",
};
const EVENT_A_SCOPE = { kind: "event", event: { id: "event-a", name: "Event A" }, year: 2027 };
const ANNUAL_SCOPE = { kind: "annual", year: 2027 };
const FINANCE_ERROR_MESSAGE = "Finance role required.";
const NOT_FOUND_MESSAGE = "Add-on not found";
const MEMBER_NOT_FOUND_MESSAGE = "Member not found";

function expectNoWrite() {
  expect(mockInsertValues).not.toHaveBeenCalled();
  expect(mockOnConflictDoUpdate).not.toHaveBeenCalled();
  expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  expect(invalidate.adminMemberDetail).not.toHaveBeenCalled();
}

describe("setMemberAddOnAttestation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectQueue.length = 0;
    vi.mocked(requireAdminContext)
      .mockReset()
      .mockResolvedValue(ADMIN_CTX as Awaited<ReturnType<typeof requireAdminContext>>);
    vi.mocked(hasAdminRole).mockReset().mockResolvedValue(true);
    mockResolveRendered.mockReset().mockResolvedValue(EVENT_A_SCOPE);
    mockDefinitionScope.mockReset().mockReturnValue({ definitionScope: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValue(false);

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-1", "purchased");

    expect(result.success).toBe(false);
    expect(result.error).toBe(FINANCE_ERROR_MESSAGE);
    expect(mockResolveRendered).not.toHaveBeenCalled();
    expectNoWrite();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "setMemberAddOnAttestation",
    });
  });

  it("writes event A's selection from an A-rendered token without reading the request scope", async () => {
    mockSelectQueue.push(
      [{ id: "add-on-1", name: "bikes", eventId: "event-a" }],
      [{ id: "member-1" }],
      [{ profileId: "member-1" }],
    );

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-1", "purchased");

    expect(result.success).toBe(true);
    expect(mockResolveRendered).toHaveBeenCalledWith(ACTOR, "event-a", "manage", { access: "read" });
    expect(mockGetRequestScope).not.toHaveBeenCalled();
    expect(mockDefinitionScope).toHaveBeenCalledWith(addOns, { eventId: "event-a", year: 2027 });
    expect(mockSelectWhere).toHaveBeenCalledWith(addOns, {
      and: [{ eq: ["addOns.id", "add-on-1"] }, { eq: ["addOns.orgId", "org-1"] }, { definitionScope: true }],
    });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        memberId: "member-1",
        addOnId: "add-on-1",
        eventId: "event-a",
        year: null,
        status: "purchased",
        source: "admin_attestation",
        attestedBy: "admin-profile-1",
        refundedAt: null,
      }),
    );
    const conflictArg = mockOnConflictDoUpdate.mock.calls[0]?.[0] as { target: unknown[]; targetWhere: unknown };
    expect(conflictArg.target).toEqual([
      "memberAddOns.orgId",
      "memberAddOns.eventId",
      "memberAddOns.memberId",
      "memberAddOns.addOnId",
    ]);
    expect(conflictArg.targetWhere).toEqual({ isNotNull: "memberAddOns.eventId" });
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminMemberDetail).toHaveBeenCalledWith("member-1");
    expect(logError).not.toHaveBeenCalled();
  });

  it("records a late refund on an archived event: attestation is reconciliation (ADR-132)", async () => {
    const archived = { kind: "event", event: { id: "event-old", name: "Old", status: "archived" }, year: 2026 };
    // Mirrors resolveRenderedEventScope: an archived event resolves only for access "read".
    mockResolveRendered.mockImplementation(
      async (_actor: unknown, _token: unknown, _op: unknown, options?: { access?: string }) => {
        if (options?.access === "read") return archived;
        throw Object.assign(new Error("This event is archived and read-only"), { code: "EVENT_READ_ONLY" });
      },
    );
    mockSelectQueue.push(
      [{ id: "add-on-1", name: "bikes", eventId: "event-old" }],
      [{ id: "member-1" }],
      [{ profileId: "member-1" }],
    );

    const result = await setMemberAddOnAttestation("event-old", "member-1", "add-on-1", "refunded");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-old", status: "refunded" }),
    );
  });

  it("refuses an add-on outside the rendered scope (e.g. event B's) and does not write", async () => {
    // The scoped lookup finds nothing: the add-on belongs to another event, year or org.
    mockSelectQueue.push([]);

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-event-b", "purchased");

    expect(result.success).toBe(false);
    expect(result.error).toBe(NOT_FOUND_MESSAGE);
    expect(mockDefinitionScope).toHaveBeenCalledWith(addOns, { eventId: "event-a", year: 2027 });
    expectNoWrite();
  });

  it("refuses a reusable add-on shadowed by event A's same-name add-on and does not write", async () => {
    const reusable = { id: "add-on-reusable", name: "bikes", eventId: null };
    const eventOwned = { id: "add-on-a", name: "bikes", eventId: "event-a" };
    mockSelectQueue.push([reusable], [reusable, eventOwned]);

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-reusable", "purchased");

    expect(result.success).toBe(false);
    expect(result.error).toBe(NOT_FOUND_MESSAGE);
    expect(mockSelectWhere).toHaveBeenNthCalledWith(2, addOns, {
      and: [{ eq: ["addOns.orgId", "org-1"] }, { eq: ["addOns.name", "bikes"] }, { definitionScope: true }],
    });
    expectNoWrite();
  });

  it("accepts a reusable add-on that event A does not shadow", async () => {
    const reusable = { id: "add-on-reusable", name: "bikes", eventId: null };
    mockSelectQueue.push([reusable], [reusable], [{ id: "member-1" }], [{ profileId: "member-1" }]);

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-reusable", "purchased");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ addOnId: "add-on-reusable", eventId: "event-a", year: null }),
    );
  });

  it("refuses when the rendered scope token is rejected and does not write", async () => {
    mockResolveRendered.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await setMemberAddOnAttestation("event-b", "member-1", "add-on-1", "purchased");

    expect(result.success).toBe(false);
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expectNoWrite();
  });

  it("rejects cross-org member (member lookup returns nothing) and does not write", async () => {
    mockSelectQueue.push([{ id: "add-on-1", name: "bikes", eventId: "event-a" }], []);

    const result = await setMemberAddOnAttestation("event-a", "member-other-org", "add-on-1", "purchased");

    expect(result.success).toBe(false);
    expect(result.error).toBe(MEMBER_NOT_FOUND_MESSAGE);
    expectNoWrite();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: MEMBER_NOT_FOUND_MESSAGE }), {
      action: "setMemberAddOnAttestation",
    });
  });

  it("refuses an event attestation for a member without that event's participation", async () => {
    mockSelectQueue.push([{ id: "add-on-1", name: "bikes", eventId: "event-a" }], [{ id: "member-1" }], []);

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-1", "purchased");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Event participation not found: member-1");
    expectNoWrite();
  });

  it("annual attestation uses the rendered active year, not the clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2028-01-15T12:00:00Z"));
    mockResolveRendered.mockResolvedValue(ANNUAL_SCOPE);
    mockSelectQueue.push([{ id: "add-on-1", name: "bikes", eventId: null }], [{ id: "member-1" }]);

    const result = await setMemberAddOnAttestation("annual:2027", "member-1", "add-on-1", "purchased");

    expect(result.success).toBe(true);
    expect(mockResolveRendered).toHaveBeenCalledWith(ACTOR, "annual:2027", "manage", { access: "read" });
    expect(mockDefinitionScope).toHaveBeenCalledWith(addOns, { eventId: null, year: 2027 });
    // No participation lookup on the annual path.
    expect(mockSelectWhere).toHaveBeenCalledTimes(2);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: null, year: 2027 }));
    const conflictArg = mockOnConflictDoUpdate.mock.calls[0]?.[0] as { target: unknown[]; targetWhere: unknown };
    expect(conflictArg.target).toEqual([
      "memberAddOns.orgId",
      "memberAddOns.memberId",
      "memberAddOns.addOnId",
      "memberAddOns.year",
    ]);
    expect(conflictArg.targetWhere).toEqual({ isNull: "memberAddOns.eventId" });
  });

  it("mark-purchased sets purchasedAt via NOW() rather than null", async () => {
    mockSelectQueue.push(
      [{ id: "add-on-1", name: "bikes", eventId: "event-a" }],
      [{ id: "member-1" }],
      [{ profileId: "member-1" }],
    );

    await setMemberAddOnAttestation("event-a", "member-1", "add-on-1", "purchased");

    const insertArg = mockInsertValues.mock.calls[0]?.[0] as { purchasedAt: unknown };
    expect(insertArg.purchasedAt).not.toBeNull();
    const conflictArg = mockOnConflictDoUpdate.mock.calls[0]?.[0] as { set: Record<string, unknown> };
    expect(conflictArg.set).toMatchObject({
      status: "purchased",
      source: "admin_attestation",
      attestedBy: "admin-profile-1",
    });
  });

  it("mark-refunded transitions status, sets refundedAt, and preserves purchasedAt", async () => {
    mockSelectQueue.push(
      [{ id: "add-on-1", name: "bikes", eventId: "event-a" }],
      [{ id: "member-1" }],
      [{ profileId: "member-1" }],
    );

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-1", "refunded");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ status: "refunded", source: "admin_attestation", purchasedAt: null }),
    );
    const insertArg = mockInsertValues.mock.calls[0]?.[0] as { refundedAt: unknown };
    expect(insertArg.refundedAt).not.toBeNull();

    const conflictArg = mockOnConflictDoUpdate.mock.calls[0]?.[0] as { set: Record<string, unknown> };
    expect(conflictArg.set.status).toBe("refunded");
    expect(conflictArg.set.refundedAt).toBeDefined();
    // purchasedAt in the SET clause is the existing column (preserved), not a null literal.
    expect(conflictArg.set.purchasedAt).toBe("memberAddOns.purchasedAt");
  });

  it("lets a finance delegate (member role + finance admin role) attest, scoped as an organizer", async () => {
    vi.mocked(requireAdminContext).mockResolvedValue(MEMBER_CTX as Awaited<ReturnType<typeof requireAdminContext>>);
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockSelectQueue.push(
      [{ id: "add-on-1", name: "bikes", eventId: "event-a" }],
      [{ id: "member-1" }],
      [{ profileId: "member-1" }],
    );

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-1", "purchased");

    expect(result.success).toBe(true);
    expect(hasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockResolveRendered).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-profile-1", role: "admin" },
      "event-a",
      "manage",
      { access: "read" },
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", eventId: "event-a", attestedBy: "member-profile-1" }),
    );
  });

  it("refuses a plain member without the finance role: no scope resolution and no writes", async () => {
    vi.mocked(requireAdminContext).mockResolvedValue(MEMBER_CTX as Awaited<ReturnType<typeof requireAdminContext>>);
    vi.mocked(hasAdminRole).mockResolvedValue(false);

    const result = await setMemberAddOnAttestation("event-a", "member-1", "add-on-1", "purchased");

    expect(result).toEqual({ success: false, error: FINANCE_ERROR_MESSAGE });
    expect(mockResolveRendered).not.toHaveBeenCalled();
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expectNoWrite();
  });
});
