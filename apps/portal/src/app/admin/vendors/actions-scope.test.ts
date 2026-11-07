import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ADR-132 scope binding for the vendor Server Actions: every write re-authorizes the token the page
 * rendered, never the event cookie or the clock, and every by-id write carries the scope predicate.
 * drizzle-orm operators are replaced with plain trees so the where clauses can be inspected.
 */

const {
  mockResolveRenderedEventScope,
  mockGetRequestEventScope,
  mockInsertValues,
  mockOnConflictDoUpdate,
  mockUpdateWhere,
  mockUpdateReturning,
  mockVendorFindFirst,
  mockPaymentFindFirst,
  mockProfileFindFirst,
  mockTxLock,
  mockTxCheck,
  mockTxDelete,
  txLog,
} = vi.hoisted(() => ({
  mockResolveRenderedEventScope: vi.fn(),
  mockGetRequestEventScope: vi.fn(),
  mockInsertValues: vi.fn(),
  mockOnConflictDoUpdate: vi.fn(),
  mockUpdateWhere: vi.fn(),
  mockUpdateReturning: vi.fn(),
  mockVendorFindFirst: vi.fn(),
  mockPaymentFindFirst: vi.fn(),
  mockProfileFindFirst: vi.fn(),
  mockTxLock: vi.fn(),
  mockTxCheck: vi.fn(),
  mockTxDelete: vi.fn(),
  // Ordered record of the queries deleteVendor runs inside its transaction.
  txLog: [] as Array<{ op: "lock" | "check" | "delete"; table: string; where: unknown; mode?: string }>,
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  const col = (column: unknown) => {
    const c = column as { name: string; table: Parameters<typeof actual.getTableName>[0] };
    return `${actual.getTableName(c.table)}.${c.name}`;
  };
  return {
    ...actual,
    and: (...conditions: unknown[]) => ({ and: conditions.filter(Boolean) }),
    or: (...conditions: unknown[]) => ({ or: conditions.filter(Boolean) }),
    eq: (column: unknown, value: unknown) => ({ eq: [col(column), value] }),
    ne: (column: unknown, value: unknown) => ({ ne: [col(column), value] }),
    isNull: (column: unknown) => ({ isNull: col(column) }),
    isNotNull: (column: unknown) => ({ isNotNull: col(column) }),
    inArray: (column: unknown, values: unknown) => ({ inArray: [col(column), values] }),
  };
});

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: (...args: unknown[]) => mockResolveRenderedEventScope(...args),
  getRequestEventScope: (...args: unknown[]) => mockGetRequestEventScope(...args),
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminVendors: vi.fn() } }));
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: (error as Error).message, code: (error as { code?: string }).code };
    }
  },
}));
vi.mock("@playa-os/db/client", async () => {
  const { getTableName } = await vi.importActual<typeof import("drizzle-orm")>("drizzle-orm");
  const nameOf = (table: unknown) => getTableName(table as Parameters<typeof getTableName>[0]);
  // deleteVendor's transaction: lock the vendor (select … for update), check each event-scoped
  // table for out-of-scope rows (select … limit 1), then delete.
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: (where: unknown) =>
          nameOf(table) === "vendors"
            ? {
                for: (mode: string) => {
                  txLog.push({ op: "lock", table: "vendors", where, mode });
                  return mockTxLock(mode);
                },
              }
            : {
                limit: () => {
                  txLog.push({ op: "check", table: nameOf(table), where });
                  return mockTxCheck(nameOf(table), where);
                },
              },
      }),
    }),
    delete: (table: unknown) => ({
      where: (where: unknown) => {
        txLog.push({ op: "delete", table: nameOf(table), where });
        return mockTxDelete(where);
      },
    }),
  };
  return {
    dbAdmin: {
      transaction: (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
      query: {
        vendors: { findFirst: (...args: unknown[]) => mockVendorFindFirst(...args) },
        vendorPayments: { findFirst: (...args: unknown[]) => mockPaymentFindFirst(...args) },
        profiles: { findFirst: (...args: unknown[]) => mockProfileFindFirst(...args) },
      },
      // The roster subquery: keep its where clause so assertions can see the roster year.
      select: () => ({ from: () => ({ where: (where: unknown) => ({ subquery: where }) }) }),
      insert: () => ({
        values: (values: unknown) => {
          mockInsertValues(values);
          return { onConflictDoUpdate: (config: unknown) => mockOnConflictDoUpdate(config) };
        },
      }),
      update: () => ({
        set: () => ({
          where: (where: unknown) => {
            mockUpdateWhere(where);
            return { returning: mockUpdateReturning };
          },
        }),
      }),
    },
  };
});

const {
  createPayment,
  createVendor,
  deleteVendor,
  updatePayment,
  updatePaymentStatus,
  updateVendor,
  upsertVendorQuote,
} = await import("./actions");
const { requireAdminContext } = await import("@playa-os/portal-auth/context");
const mockRequireAdminContext = vi.mocked(requireAdminContext);

const eventA = { id: "event-a", name: "First 2030" };
const eventB = { id: "event-b", name: "Second 2030" };
const scopeA = { kind: "event", event: eventA, year: 2030 };
const annual2030 = { kind: "annual", year: 2030 };

/** Flatten a predicate tree into readable leaves, descending into subqueries. */
function leaves(node: unknown): string[] {
  if (node == null || typeof node !== "object") return [];
  const n = node as Record<string, unknown>;
  if (Array.isArray(n.and)) return n.and.flatMap(leaves);
  if (Array.isArray(n.or)) return [`(${n.or.flatMap(leaves).join(" OR ")})`];
  if (n.subquery) return leaves(n.subquery).map((leaf) => `roster: ${leaf}`);
  if (Array.isArray(n.eq)) return [`${n.eq[0]} = ${String(n.eq[1])}`];
  if (Array.isArray(n.ne)) return [`${n.ne[0]} <> ${String(n.ne[1])}`];
  if (typeof n.isNull === "string") return [`${n.isNull} IS NULL`];
  if (typeof n.isNotNull === "string") return [`${n.isNotNull} IS NOT NULL`];
  if (Array.isArray(n.inArray)) return [`${n.inArray[0]} IN`, ...leaves(n.inArray[1])];
  return [];
}

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAdminContext.mockReset();
  mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" } as never);
  mockProfileFindFirst.mockResolvedValue({ role: "admin", adminRoles: null, isDeveloper: false });
  mockVendorFindFirst.mockResolvedValue({ id: "vendor-1" });
  mockPaymentFindFirst.mockResolvedValue(undefined);
  txLog.length = 0;
  for (const mock of [mockTxLock, mockTxCheck, mockTxDelete]) mock.mockReset();
  mockTxLock.mockResolvedValue([{ id: "vendor-1" }]);
  mockTxCheck.mockResolvedValue([]);
  mockTxDelete.mockResolvedValue(undefined);
  mockOnConflictDoUpdate.mockResolvedValue(undefined);
  // The token decides the scope; the cookie (getRequestEventScope) now points at event B.
  mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: eventB, year: 2030 });
  mockResolveRenderedEventScope.mockImplementation(async (_actor: unknown, token: unknown) => {
    if (token === "event-a") return scopeA;
    if (token === "annual:2030") return annual2030;
    throw Object.assign(new Error("Missing event scope"), { code: "FORBIDDEN" });
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("upsertVendorQuote", () => {
  it("saves an A-rendered quote to event A even after the cookie switched to B", async () => {
    const result = await upsertVendorQuote(
      form({ scope: "event-a", vendorId: "vendor-1", year: "1999", quoteAmount: "500" }),
    );

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      "event-a",
      "manage",
    );
    expect(mockGetRequestEventScope).not.toHaveBeenCalled();
    // event_id = A; the year is the event's, never the client-supplied one.
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-a", vendorId: "vendor-1", year: 2030, orgId: "org-1" }),
    );
    // Event path conflicts on vendor_quotes_event_vendor_key.
    const conflict = mockOnConflictDoUpdate.mock.calls[0]?.[0] as { target: { name: string }[]; targetWhere: unknown };
    expect(conflict.target.map((c) => c.name)).toEqual(["org_id", "event_id", "vendor_id"]);
    expect(leaves(conflict.targetWhere)).toEqual(["vendor_quotes.event_id IS NOT NULL"]);
    // The vendor must be on the event year's roster in this org.
    expect(leaves(mockVendorFindFirst.mock.calls[0]?.[0].where)).toEqual(
      expect.arrayContaining(["vendors.id = vendor-1", "vendors.org_id = org-1", "vendors.year = 2030"]),
    );
  });

  it("keeps the legacy (vendor, year) key with no event on the annual path", async () => {
    await upsertVendorQuote(form({ scope: "annual:2030", vendorId: "vendor-1" }));

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: null, year: 2030 }));
    const conflict = mockOnConflictDoUpdate.mock.calls[0]?.[0] as { target: { name: string }[]; targetWhere: unknown };
    expect(conflict.target.map((c) => c.name)).toEqual(["org_id", "vendor_id", "year"]);
    expect(leaves(conflict.targetWhere)).toEqual(["vendor_quotes.event_id IS NULL"]);
  });

  it("refuses a vendor outside the scope's roster without writing", async () => {
    mockVendorFindFirst.mockResolvedValue(undefined);
    const result = await upsertVendorQuote(form({ scope: "event-a", vendorId: "vendor-2026" }));
    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("refuses a form with no scope token", async () => {
    const result = await upsertVendorQuote(form({ vendorId: "vendor-1" }));
    expect(result).toMatchObject({ success: false, error: "Missing event scope" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("createVendor", () => {
  it("uses the resolved annual year, never the clock, when the form sends no year", async () => {
    // January of the year after the configured camp year: the clock would say 2031.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));

    const result = await createVendor(form({ scope: "annual:2030", name: "Water Co", serviceType: "water" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2030, orgId: "org-1" }));
    expect(mockGetRequestEventScope).not.toHaveBeenCalled();
  });

  it("ignores a client-supplied year and writes the event's year", async () => {
    await createVendor(form({ scope: "event-a", name: "Power Co", serviceType: "power", year: "1999" }));
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2030 }));
  });
});

describe("vendor update/delete stay on the rendered roster", () => {
  it("refuses deleting a vendor outside the scope year, with the roster year in the where clause", async () => {
    mockTxLock.mockResolvedValue([]);
    const result = await deleteVendor(form({ scope: "event-a", vendorId: "vendor-2026" }));

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    const [lock] = txLog;
    expect(lock).toMatchObject({ op: "lock", mode: "update" });
    expect(leaves(lock?.where)).toEqual(["vendors.id = vendor-2026", "vendors.org_id = org-1", "vendors.year = 2030"]);
    // Not found: neither the usage checks nor the delete run.
    expect(txLog).toHaveLength(1);
    expect(mockTxCheck).not.toHaveBeenCalled();
    expect(mockTxDelete).not.toHaveBeenCalled();
  });

  it("refuses an A-rendered delete when the shared vendor has event B or annual rows", async () => {
    mockTxCheck.mockImplementation(async (table: string) => (table === "vendor_quotes" ? [{ id: "quote-b" }] : []));
    const result = await deleteVendor(form({ scope: "event-a", vendorId: "vendor-1" }));

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockTxDelete).not.toHaveBeenCalled();
    expect(txLog.some((entry) => entry.op === "delete")).toBe(false);
    const checks = txLog.filter((entry) => entry.op === "check");
    expect(checks.map((entry) => entry.table)).toEqual(["vendor_payments", "vendor_quotes", "budget_items"]);
    for (const check of checks) {
      expect(leaves(check.where)).toEqual([
        `${check.table}.org_id = org-1`,
        `${check.table}.vendor_id = vendor-1`,
        `(${check.table}.event_id IS NULL OR ${check.table}.event_id <> event-a)`,
      ]);
    }
  });

  it("refuses an annual delete when the shared vendor has event rows", async () => {
    mockTxCheck.mockImplementation(async (table: string) => (table === "vendor_payments" ? [{ id: "payment-a" }] : []));
    const result = await deleteVendor(form({ scope: "annual:2030", vendorId: "vendor-1" }));

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockTxDelete).not.toHaveBeenCalled();
    const checks = txLog.filter((entry) => entry.op === "check");
    expect(checks.map((entry) => entry.table)).toEqual(["vendor_payments", "vendor_quotes", "budget_items"]);
    expect(leaves(checks[0]?.where)).toEqual([
      "vendor_payments.org_id = org-1",
      "vendor_payments.vendor_id = vendor-1",
      "vendor_payments.event_id IS NOT NULL",
    ]);
    // Quotes and budget items carry their own year, unconstrained by the vendor's roster year.
    for (const check of checks.slice(1)) {
      expect(leaves(check.where)).toEqual([
        `${check.table}.org_id = org-1`,
        `${check.table}.vendor_id = vendor-1`,
        `(${check.table}.event_id IS NOT NULL OR ${check.table}.year IS NULL OR ${check.table}.year <> 2030)`,
      ]);
    }
  });

  it("refuses an annual delete when an annual quote of another year exists", async () => {
    mockTxCheck.mockImplementation(async (table: string) => (table === "vendor_quotes" ? [{ id: "quote-2029" }] : []));
    const result = await deleteVendor(form({ scope: "annual:2030", vendorId: "vendor-1" }));

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockTxDelete).not.toHaveBeenCalled();
  });

  it("refuses an annual delete when a budget item has no year", async () => {
    mockTxCheck.mockImplementation(async (table: string) =>
      table === "budget_items" ? [{ id: "item-null-year" }] : [],
    );
    const result = await deleteVendor(form({ scope: "annual:2030", vendorId: "vendor-1" }));

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockTxDelete).not.toHaveBeenCalled();
  });

  it("deletes an annual vendor whose rows are all annual rows of the same year", async () => {
    const result = await deleteVendor(form({ scope: "annual:2030", vendorId: "vendor-1" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockTxDelete).toHaveBeenCalledTimes(1);
  });

  it("deletes an A-rendered vendor whose rows all belong to event A", async () => {
    const result = await deleteVendor(form({ scope: "event-a", vendorId: "vendor-1" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockTxDelete).toHaveBeenCalledTimes(1);
    expect(leaves(mockTxDelete.mock.calls[0]?.[0])).toEqual([
      "vendors.id = vendor-1",
      "vendors.org_id = org-1",
      "vendors.year = 2030",
    ]);
  });

  it("locks the vendor for update, runs the 3 out-of-scope checks, then deletes, in that order", async () => {
    await deleteVendor(form({ scope: "event-a", vendorId: "vendor-1" }));

    expect(txLog.map(({ op, table, mode }) => [op, table, mode])).toEqual([
      ["lock", "vendors", "update"],
      ["check", "vendor_payments", undefined],
      ["check", "vendor_quotes", undefined],
      ["check", "budget_items", undefined],
      ["delete", "vendors", undefined],
    ]);
  });

  it("refuses updating a vendor outside the scope year", async () => {
    mockUpdateReturning.mockResolvedValue([]);
    const result = await updateVendor(form({ scope: "annual:2030", vendorId: "vendor-2026", name: "X" }));

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(leaves(mockUpdateWhere.mock.calls[0]?.[0])).toEqual(
      expect.arrayContaining(["vendors.org_id = org-1", "vendors.year = 2030"]),
    );
  });
});

describe("payments follow the rendered event", () => {
  it("creates an A-rendered payment with event_id = A for a roster vendor", async () => {
    await createPayment(form({ scope: "event-a", vendorId: "vendor-1", amount: "100" }));
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-a", vendorId: "vendor-1", orgId: "org-1" }),
    );
  });

  it("creates an annual payment with no event", async () => {
    await createPayment(form({ scope: "annual:2030", vendorId: "vendor-1", amount: "100" }));
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: null }));
  });

  it("refuses updating B's payment from an A-rendered form, scoping the where clause to A", async () => {
    mockUpdateReturning.mockResolvedValue([]);
    const result = await updatePayment(form({ scope: "event-a", paymentId: "pay-b", amount: "10" }));

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(leaves(mockUpdateWhere.mock.calls[0]?.[0])).toEqual([
      "vendor_payments.id = pay-b",
      "vendor_payments.org_id = org-1",
      "vendor_payments.event_id = event-a",
      "vendor_payments.vendor_id IN",
      "roster: vendors.org_id = org-1",
      "roster: vendors.year = 2030",
    ]);
  });

  it("scopes an annual status change to event-less payments of the year's roster", async () => {
    mockPaymentFindFirst.mockResolvedValue(undefined);
    const result = await updatePaymentStatus(form({ scope: "annual:2030", paymentId: "pay-a", status: "paid" }));

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(leaves(mockPaymentFindFirst.mock.calls[0]?.[0].where)).toEqual([
      "vendor_payments.id = pay-a",
      "vendor_payments.org_id = org-1",
      "vendor_payments.event_id IS NULL",
      "vendor_payments.vendor_id IN",
      "roster: vendors.org_id = org-1",
      "roster: vendors.year = 2030",
    ]);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("keeps the scope predicate on the optimistic status write", async () => {
    mockPaymentFindFirst.mockResolvedValue({ status: "pending" });
    mockUpdateReturning.mockResolvedValue([{ id: "pay-a" }]);
    const result = await updatePaymentStatus(form({ scope: "event-a", paymentId: "pay-a", status: "paid" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(leaves(mockUpdateWhere.mock.calls[0]?.[0])).toEqual(
      expect.arrayContaining(["vendor_payments.event_id = event-a", "vendor_payments.status = pending"]),
    );
  });
});

describe("finance delegates (role member + adminRoles finance)", () => {
  const delegateCtx = { orgId: "org-1", profileId: "delegate-1", role: "member" };

  beforeEach(() => {
    mockRequireAdminContext.mockReset();
    mockRequireAdminContext.mockResolvedValue(delegateCtx as never);
    mockProfileFindFirst.mockReset();
  });

  it("createVendor scopes a finance delegate as an organizer and writes the vendor", async () => {
    mockProfileFindFirst.mockResolvedValue({ role: "member", adminRoles: ["finance"], isDeveloper: false });

    const result = await createVendor(form({ scope: "event-a", name: "Water Co", serviceType: "water" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-1", role: "admin" },
      "event-a",
      "manage",
    );
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2030, orgId: "org-1" }));
  });

  it("createPayment scopes a finance delegate as an organizer and writes the payment", async () => {
    mockProfileFindFirst.mockResolvedValue({ role: "member", adminRoles: ["finance"], isDeveloper: false });

    const result = await createPayment(form({ scope: "event-a", vendorId: "vendor-1", amount: "100" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-1", role: "admin" },
      "event-a",
      "manage",
      { access: "read" },
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-a", vendorId: "vendor-1", orgId: "org-1" }),
    );
  });

  it.each([
    ["no admin roles", []],
    ["a non-finance admin role", ["shifts"]],
  ])("createVendor denies a plain member with %s before scope or write", async (_label, adminRoles) => {
    mockProfileFindFirst.mockResolvedValue({ role: "member", adminRoles, isDeveloper: false });

    const result = await createVendor(form({ scope: "event-a", name: "Water Co", serviceType: "water" }));

    expect(result).toMatchObject({ success: false, error: "Finance role required" });
    expect(mockResolveRenderedEventScope).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it.each([
    ["no admin roles", []],
    ["a non-finance admin role", ["shifts"]],
  ])("createPayment denies a plain member with %s before scope or write", async (_label, adminRoles) => {
    mockProfileFindFirst.mockResolvedValue({ role: "member", adminRoles, isDeveloper: false });

    const result = await createPayment(form({ scope: "event-a", vendorId: "vendor-1", amount: "100" }));

    expect(result).toMatchObject({ success: false, error: "Finance role required" });
    expect(mockResolveRenderedEventScope).not.toHaveBeenCalled();
    expect(mockVendorFindFirst).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("archived events (ADR-132): vendor payments are reconciliation, vendor config is not", () => {
  const archived = { kind: "event", event: { id: "event-old", name: "Old 2029", status: "archived" }, year: 2029 };

  beforeEach(() => {
    // Mirrors resolveRenderedEventScope: an archived event resolves only for access "read".
    mockResolveRenderedEventScope.mockImplementation(
      async (_actor: unknown, _token: unknown, _op: unknown, options?: { access?: string }) => {
        if (options?.access === "read") return archived;
        throw Object.assign(new Error("This event is archived and read-only"), { code: "EVENT_READ_ONLY" });
      },
    );
  });

  it("records a late vendor payment on an archived event", async () => {
    const result = await createPayment(form({ scope: "event-old", vendorId: "vendor-1", amount: "100" }));

    expect(result).toMatchObject({ success: true });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-old" }));
  });

  it("corrects a recorded vendor payment on an archived event", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: "pay-1" }]);
    const result = await updatePayment(form({ scope: "event-old", paymentId: "pay-1", amount: "120" }));

    expect(result).toMatchObject({ success: true });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("marks a vendor payment paid on an archived event", async () => {
    mockPaymentFindFirst.mockResolvedValue({ status: "pending" });
    mockUpdateReturning.mockResolvedValue([{ id: "pay-1" }]);
    const result = await updatePaymentStatus(form({ scope: "event-old", paymentId: "pay-1", status: "paid" }));

    expect(result).toMatchObject({ success: true });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("refuses creating a vendor on an archived event, with nothing written", async () => {
    const result = await createVendor(form({ scope: "event-old", name: "Late Vendor" }));

    expect(result).toMatchObject({ success: false, code: "EVENT_READ_ONLY" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});
