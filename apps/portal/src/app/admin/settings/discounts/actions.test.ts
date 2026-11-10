import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockHasAdminRole,
  mockResolveRendered,
  mockGetScope,
  mockInsertValues,
  mockLinkValues,
  mockUpdateReturning,
  whereArgs,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockResolveRendered: vi.fn(),
  mockGetScope: vi.fn(),
  mockInsertValues: vi.fn(),
  mockLinkValues: vi.fn(),
  mockUpdateReturning: vi.fn(),
  whereArgs: [] as unknown[],
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireAdminContext,
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));

vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: mockResolveRendered,
  getRequestEventScope: mockGetScope,
}));

// Plain descriptors so the update's where clause can be asserted structurally.
vi.mock("drizzle-orm", () => ({
  and: (...conds: unknown[]) => ({ and: conds }),
  eq: (column: unknown, value: unknown) => ({ eq: [column, value] }),
}));

vi.mock("@playa-os/db/schema", () => ({
  discountCodes: { id: "discount_codes.id", orgId: "discount_codes.org_id", year: "discount_codes.year" },
  discountCodeEvents: "discount_code_events",
}));

// The scope filter has its own test (discount-scope.test.ts); here it is a descriptor.
vi.mock("./discount-scope", () => ({
  discountScopeWhere: (orgId: string, scope: unknown) => ({ scope: [orgId, scope] }),
}));

vi.mock("@playa-os/db/client", () => {
  // The code insert returns its id; the link insert (discount_code_events) is awaited directly.
  const insert = (table: unknown) => ({
    values: (values: unknown) => {
      if (table === "discount_code_events") return Promise.resolve(mockLinkValues(values));
      const pending = Promise.resolve().then(() => mockInsertValues(values));
      return { returning: () => pending.then(() => [{ id: "disc-new" }]) };
    },
  });
  return {
    dbAdmin: {
      transaction: (fn: (tx: unknown) => Promise<unknown>) => fn({ insert }),
      update: () => ({
        set: () => ({
          where: (clause: unknown) => {
            whereArgs.push(clause);
            return { returning: () => mockUpdateReturning() };
          },
        }),
      }),
    },
  };
});

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { settingsDiscounts: vi.fn() },
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { createDiscountCode, toggleDiscountCode } from "./actions";

const ACTOR = { orgId: "org-1", profileId: "admin-user", role: "admin" };
// Finance delegate: role "member" with adminRoles ["finance"].
const DELEGATE = { orgId: "org-1", profileId: "delegate-user", role: "member" };
const EVENT_A = { id: "event-a", name: "Burn 2030", slug: "burn-2030", startDate: "2030-08-25", endDate: null };

function discountForm(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

describe("createDiscountCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockReset().mockResolvedValue({ ...ACTOR, email: "admin@test.com" });
    mockHasAdminRole.mockReset().mockResolvedValue(true);
    mockResolveRendered.mockReset().mockResolvedValue({ kind: "annual", year: 2030 });
    mockInsertValues.mockReset().mockResolvedValue(undefined);
    mockLinkValues.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("inserts discount code with uppercase code and the rendered scope's year", async () => {
    await createDiscountCode(
      discountForm({
        code: "earlybird",
        description: "Early bird discount",
        discount_type: "percent",
        discount_value: "10",
        scope: "annual:2030",
      }),
    );

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "EARLYBIRD",
        description: "Early bird discount",
        discountType: "percent",
        discountValue: "10",
        year: 2030,
        orgId: "org-1",
      }),
    );
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("links an event code to event A from the submitted token, with no year, even after the selection switched to B", async () => {
    // The cookie/selection would now say B (2031); the action must never read it.
    mockGetScope.mockResolvedValue({ kind: "event", event: { ...EVENT_A, id: "event-b" }, year: 2031 });
    mockResolveRendered.mockResolvedValue({ kind: "event", event: EVENT_A, year: 2030 });

    await createDiscountCode(
      discountForm({ code: "a", description: "A", discount_type: "fixed", discount_value: "5", scope: "event-a" }),
    );

    expect(mockResolveRendered).toHaveBeenCalledWith(ACTOR, "event-a", "manage");
    expect(mockGetScope).not.toHaveBeenCalled();
    // ADR-129: an event-owned code carries no year; the link row is its event.
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ code: "A", year: null }));
    expect(mockLinkValues).toHaveBeenCalledWith({ orgId: "org-1", discountCodeId: "disc-new", eventId: "event-a" });
  });

  it("writes no link row for an annual code", async () => {
    await createDiscountCode(
      discountForm({ code: "y", description: "Y", discount_type: "fixed", discount_value: "5", scope: "annual:2030" }),
    );

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2030 }));
    expect(mockLinkValues).not.toHaveBeenCalled();
  });

  it("answers a code the camp already has as CONFLICT", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Failed query", { cause: { code: "23505" } });
    });

    const result = await createDiscountCode(
      discountForm({ code: "dup", description: "D", discount_type: "fixed", discount_value: "5", scope: "event-a" }),
    );

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockLinkValues).not.toHaveBeenCalled();
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });

  it("uses the configured active year on the annual path, not the clock in January of the next year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    mockResolveRendered.mockResolvedValue({ kind: "annual", year: 2030 });

    await createDiscountCode(
      discountForm({
        code: "jan",
        description: "J",
        discount_type: "fixed",
        discount_value: "5",
        scope: "annual:2030",
      }),
    );

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2030 }));
  });

  it("refuses without inserting when the rendered scope is rejected", async () => {
    mockResolveRendered.mockRejectedValue(new ForbiddenError("Choose an event for this year"));

    const result = await createDiscountCode(
      discountForm({ code: "x", description: "X", discount_type: "fixed", discount_value: "5", scope: "annual:2030" }),
    );

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });

  it("handles optional fields as null when not provided", async () => {
    await createDiscountCode(
      discountForm({
        code: "summer25",
        description: "Summer deal",
        discount_type: "fixed",
        discount_value: "50",
        scope: "annual:2030",
      }),
    );

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "SUMMER25",
        maxUses: null,
        validFrom: null,
        validUntil: null,
      }),
    );
  });

  it("parses max_uses and date fields when provided", async () => {
    await createDiscountCode(
      discountForm({
        code: "limited",
        description: "Limited use",
        discount_type: "fixed",
        discount_value: "25",
        max_uses: "100",
        valid_from: "2030-01-01",
        valid_until: "2030-12-31",
        scope: "annual:2030",
      }),
    );

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        maxUses: 100,
        validFrom: "2030-01-01",
        validUntil: "2030-12-31",
      }),
    );
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Duplicate code");
    });

    await createDiscountCode(
      discountForm({
        code: "dup",
        description: "Duplicate",
        discount_type: "percent",
        discount_value: "5",
        scope: "annual:2030",
      }),
    );

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "createDiscountCode" });
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });

  it("lets a finance delegate create a code, scoped as an organizer of their own org", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...DELEGATE, email: "delegate@test.com" });

    const result = await createDiscountCode(
      discountForm({
        code: "fin",
        description: "F",
        discount_type: "fixed",
        discount_value: "5",
        scope: "annual:2030",
      }),
    );

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockResolveRendered).toHaveBeenCalledWith({ ...DELEGATE, role: "admin" }, "annual:2030", "manage");
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ code: "FIN", year: 2030, orgId: "org-1" }));
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
  });

  it("refuses a plain member without resolving scope or inserting", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...DELEGATE, email: "member@test.com" });
    mockHasAdminRole.mockResolvedValue(false);

    const result = await createDiscountCode(
      discountForm({ code: "no", description: "N", discount_type: "fixed", discount_value: "5", scope: "annual:2030" }),
    );

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockResolveRendered).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });
});

describe("toggleDiscountCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    whereArgs.length = 0;
    mockRequireAdminContext.mockReset().mockResolvedValue({ ...ACTOR, email: "admin@test.com" });
    mockHasAdminRole.mockReset().mockResolvedValue(true);
    mockResolveRendered.mockReset().mockResolvedValue({ kind: "event", event: EVENT_A, year: 2030 });
    mockUpdateReturning.mockReset().mockResolvedValue([{ id: "disc-1" }]);
  });

  it("scopes the update to the codes linked to the rendered event, then invalidates cache", async () => {
    const result = await toggleDiscountCode("disc-1", false, "event-a");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockResolveRendered).toHaveBeenCalledWith(ACTOR, "event-a", "manage");
    expect(mockGetScope).not.toHaveBeenCalled();
    expect(whereArgs).toEqual([
      {
        and: [{ eq: ["discount_codes.id", "disc-1"] }, { scope: ["org-1", { kind: "event", eventId: "event-a" }] }],
      },
    ]);
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("scopes the annual path's update to the rendered year", async () => {
    mockResolveRendered.mockResolvedValue({ kind: "annual", year: 2030 });

    await toggleDiscountCode("disc-1", false, "annual:2030");

    expect(whereArgs).toEqual([
      { and: [{ eq: ["discount_codes.id", "disc-1"] }, { scope: ["org-1", { kind: "annual", year: 2030 }] }] },
    ]);
  });

  it("refuses a code outside the rendered scope as NOT_FOUND", async () => {
    mockUpdateReturning.mockResolvedValue([]);

    const result = await toggleDiscountCode("disc-of-event-b", true, "event-a");

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });

  it("refuses without updating when the rendered scope is rejected", async () => {
    mockResolveRendered.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await toggleDiscountCode("disc-1", true, "event-b");

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(whereArgs).toEqual([]);
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockUpdateReturning.mockRejectedValueOnce(new Error("Update failed"));

    await toggleDiscountCode("disc-1", true, "event-a");

    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "toggleDiscountCode" });
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });

  it("lets a finance delegate toggle a code, scoped as an organizer of their own org", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...DELEGATE, email: "delegate@test.com" });

    const result = await toggleDiscountCode("disc-1", false, "event-a");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockResolveRendered).toHaveBeenCalledWith({ ...DELEGATE, role: "admin" }, "event-a", "manage");
    expect(whereArgs).toHaveLength(1);
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
  });

  it("refuses a plain member without resolving scope or updating", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...DELEGATE, email: "member@test.com" });
    mockHasAdminRole.mockResolvedValue(false);

    const result = await toggleDiscountCode("disc-1", true, "event-a");

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockResolveRendered).not.toHaveBeenCalled();
    expect(whereArgs).toEqual([]);
    expect(invalidate.settingsDiscounts).not.toHaveBeenCalled();
  });
});
