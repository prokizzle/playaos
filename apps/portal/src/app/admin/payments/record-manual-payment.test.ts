import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * recordManualPayment is how money gets into the ledger by hand, and it decides two things
 * that nothing downstream re-checks:
 *
 *  - Who the payment is *for*. The payer and the recipient are different people whenever an
 *    admin records one member covering another's dues. Get the split wrong and the payment
 *    lands on the wrong ledger — the recipient still reads as unpaid and the payer is
 *    credited twice.
 *  - Whether the recipient gets activated. An approved profile whose dues come out "paid"
 *    is promoted to active/member inside the same transaction. If that check misfires, a
 *    member is either stranded in approved after paying in full, or activated without it.
 *
 * The activation branch asks `isDuesPaid` about the active year's ledger (playa-0i3qp.29):
 * the event's balance when the year has one event, else the annual ledger. The mock below
 * answers per ledger, so a test can make the two disagree. That is the production hazard: the
 * annual ledger excludes event rows, so for an event year it sees owed = 0 and calls any
 * payment "paid". Its SQL is covered by the dues-scope integration test.
 *
 * `actions.test.ts` in this directory covers the finance gate via a db Proxy that throws on
 * any non-`query` access, so these tests need their own file rather than an extension of it.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    profile: null as unknown,
    paymentStatus: "unpaid",
    /** Status on the event ledger, and whether the recipient participates in the event. */
    eventPaymentStatus: "unpaid",
    isEventParticipant: true,
    scope: { year: 2026 } as { year: number; eventId?: string },
    /** Rows handed to `tx.insert(...).values(...)`, tagged with the table. */
    inserted: [] as { table: string; values: unknown }[],
    updates: [] as { values: unknown; condition: unknown }[],
    paymentRows: [{ id: "payment-1" }] as unknown[],
  };
  return {
    state,
    mockRequireAdminContext: vi.fn(),
    mockProfileHasAdminRole: vi.fn(),
    mockGetActiveYear: vi.fn(),
    mockTrack: vi.fn(),
    mockFindFirstProfile: vi.fn(),
  };
});

/** Any table/column resolves to a sentinel, so the schema list never needs maintaining. */
const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  asc: (left: unknown): Condition => ({ type: "asc", left }),
  gte: (left: unknown, right: unknown): Condition => ({ type: "gte", left, right }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ type: "sql", strings, values }),
}));

vi.mock("drizzle-orm/pg-core", () => ({ alias: (table: unknown) => table }));

const tx = vi.hoisted(() => ({
  insert: (table: { __table?: string }) => ({
    values: (values: unknown) => {
      const name = table?.__table ?? "unknown";
      h.state.inserted.push({ table: name, values });
      const result = {
        returning: async () => h.state.paymentRows,
        // `tx.insert(duesPayments).values(...)` is awaited directly, with no `.returning()`.
        // biome-ignore lint/suspicious/noThenProperty: intentional thenable stub
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve(undefined).then(resolve, reject),
      };
      return result;
    },
  }),
  update: () => ({
    set: (values: unknown) => ({
      where: async (condition: unknown) => {
        h.state.updates.push({ values, condition });
      },
    }),
  }),
  query: {
    profiles: { findFirst: async () => h.state.profile },
  },
  // Plain array, matching drizzle-orm/postgres-js. NOT `{ rows: [...] }`.
  execute: async () => [{ get_payment_status: h.state.paymentStatus }],
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { profiles: { findFirst: h.mockFindFirstProfile } },
    transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ profileHasAdminRole: h.mockProfileHasAdminRole }));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: h.mockGetActiveYear }));
vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({
  resolveDuesScope: async (_orgId: string, year: number) => ({ ...h.state.scope, year }),
  isDuesPaid: async (_tx: unknown, _orgId: string, _userId: string, scope: { eventId?: string }) =>
    (scope.eventId ? h.state.eventPaymentStatus : h.state.paymentStatus) === "paid",
  getMemberDuesBalance: async () =>
    h.state.isEventParticipant ? { paymentStatus: h.state.eventPaymentStatus } : undefined,
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { MANUAL_PAYMENT_RECORDED: "manual_payment_recorded" },
  track: h.mockTrack,
}));

vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({ buildRefundablePaymentOptions: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/client", () => ({ GivebutterClient: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({ getGivebutterSecrets: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/verify-refund", () => ({ requireVerifiedGivebutterRefund: vi.fn() }));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminPayments: vi.fn(), adminProfiles: vi.fn() },
}));

vi.mock("@playa-os/portal-infra/db/errors", () => ({ isUniqueViolation: vi.fn(() => false) }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { recordManualPayment } from "./actions";

/** Every bound value in a condition tree, so scoping can be asserted. */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  return out;
}

function form(fields: Record<string, string | null>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== null) fd.set(k, v);
  return fd;
}

function rowFor(table: string) {
  return h.state.inserted.find((i) => i.table === table)?.values as Record<string, unknown> | undefined;
}

const VALID = { user_id: "payer-1", amount: "250", method: "cash", notes: "paid at the meeting" };

describe("recordManualPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.inserted.length = 0;
    h.state.updates.length = 0;
    h.state.profile = { status: "approved" };
    h.state.paymentStatus = "unpaid";
    h.state.eventPaymentStatus = "unpaid";
    h.state.isEventParticipant = true;
    h.state.scope = { year: 2026 };
    h.state.paymentRows = [{ id: "payment-1" }];
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    h.mockFindFirstProfile.mockResolvedValue({ role: "admin", adminRoles: ["finance"], isDeveloper: false });
    h.mockProfileHasAdminRole.mockReturnValue(true);
    h.mockGetActiveYear.mockResolvedValue({ year: 2026 });
  });

  describe("gating and validation", () => {
    it("refuses an admin without the finance sub-role", async () => {
      h.mockProfileHasAdminRole.mockReturnValue(false);

      const result = await recordManualPayment(form(VALID));

      expect(result.success).toBe(false);
      expect(h.state.inserted).toHaveLength(0);
    });

    it("refuses when the org has no active camp year", async () => {
      // The year is what the dues row is filed under; without it the payment cannot be
      // attributed to a season at all.
      h.mockGetActiveYear.mockResolvedValue(null);

      const result = await recordManualPayment(form(VALID));

      expect(result.success).toBe(false);
      expect(h.state.inserted).toHaveLength(0);
    });

    it("rejects a missing payer", async () => {
      const result = await recordManualPayment(form({ ...VALID, user_id: null }));

      expect(result.success).toBe(false);
      expect(h.state.inserted).toHaveLength(0);
    });

    it("rejects a missing payment method", async () => {
      const result = await recordManualPayment(form({ ...VALID, method: null }));

      expect(result.success).toBe(false);
      expect(h.state.inserted).toHaveLength(0);
    });

    it("rejects a non-numeric amount instead of writing NaN to the ledger", async () => {
      // A bare parseFloat here would yield NaN, and NaN.toString() puts the literal
      // string "NaN" into a numeric column.
      const result = await recordManualPayment(form({ ...VALID, amount: "not a number" }));

      expect(result.success).toBe(false);
      expect(h.state.inserted).toHaveLength(0);
    });

    it.each([
      ["zero", "0"],
      ["negative", "-50"],
    ])("rejects a %s amount", async (_label, amount) => {
      const result = await recordManualPayment(form({ ...VALID, amount }));

      expect(result.success).toBe(false);
      expect(h.state.inserted).toHaveLength(0);
    });
  });

  describe("the ledger rows", () => {
    it("records the payment against the payer, scoped to the org", async () => {
      const result = await recordManualPayment(form(VALID));

      expect(result.success).toBe(true);
      expect(rowFor("payments")).toMatchObject({
        userId: "payer-1",
        amount: "250",
        paymentMethod: "cash",
        paymentStatus: "succeeded",
        orgId: "org-1",
      });
    });

    it("files the dues row under the active camp year, not the server clock", async () => {
      // Deriving the year from the clock files a late-season payment under the wrong year.
      h.mockGetActiveYear.mockResolvedValue({ year: 2019 });

      await recordManualPayment(form(VALID));

      expect(rowFor("duesPayments")).toMatchObject({ year: 2019, eventId: null, orgId: "org-1" });
    });

    it("files an event-year payment on the event, with no year", async () => {
      // The annual ledger excludes event rows, so an annual line in an event year would leave
      // the member's event balance unpaid (playa-0i3qp.29).
      h.state.scope = { year: 2026, eventId: "event-1" };

      const result = await recordManualPayment(form(VALID));

      expect(result.success).toBe(true);
      expect(rowFor("duesPayments")).toMatchObject({ eventId: "event-1", year: null, orgId: "org-1" });
    });

    it("refuses an event-year payment for someone who is not in the event", async () => {
      h.state.scope = { year: 2026, eventId: "event-1" };
      h.state.isEventParticipant = false;

      const result = await recordManualPayment(form(VALID));

      expect(result.success).toBe(false);
      expect(h.state.inserted).toHaveLength(0);
    });

    it("credits a self-payment to the payer with no third-party attribution", async () => {
      await recordManualPayment(form(VALID));

      expect(rowFor("duesPayments")).toMatchObject({ userId: "payer-1", paidByUserId: null });
    });

    it("credits the recipient and attributes the payer when one member covers another", async () => {
      const result = await recordManualPayment(form({ ...VALID, paid_for_user_id: "member-2" }));

      expect(result.success).toBe(true);
      // The dues row must land on the recipient, or they still read as unpaid while the
      // payer is credited twice.
      expect(rowFor("duesPayments")).toMatchObject({ userId: "member-2", paidByUserId: "payer-1" });
      // The payment itself still belongs to whoever handed over the money.
      expect(rowFor("payments")).toMatchObject({ userId: "payer-1" });
    });

    it("treats paying explicitly for yourself as a self-payment", async () => {
      // paid_for_user_id === payer is the same transaction as omitting it; recording the
      // payer as having paid on their own behalf would be a meaningless attribution.
      await recordManualPayment(form({ ...VALID, paid_for_user_id: "payer-1" }));

      expect(rowFor("duesPayments")).toMatchObject({ userId: "payer-1", paidByUserId: null });
    });

    it("falls back to a stock description when no note is given", async () => {
      await recordManualPayment(form({ ...VALID, notes: null }));

      expect(rowFor("duesPayments")).toMatchObject({ description: "Manual payment" });
    });

    it("carries the admin's note onto the dues row", async () => {
      await recordManualPayment(form(VALID));

      expect(rowFor("duesPayments")).toMatchObject({ description: "paid at the meeting" });
    });

    it("aborts when the payment insert returns no row", async () => {
      h.state.paymentRows = [];

      const result = await recordManualPayment(form(VALID));

      // Without the payment id there is nothing to hang the dues row off. Dropping the
      // explicit guard still fails — but as a TypeError on `payment.id`, so the assertion
      // is on the message rather than merely on failing.
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toBe("Failed to record payment");
      expect(h.state.inserted.some((i) => i.table === "duesPayments")).toBe(false);
    });
  });

  describe("activation", () => {
    it("activates an approved member whose dues are now fully paid", async () => {
      h.state.profile = { status: "approved" };
      h.state.paymentStatus = "paid";

      await recordManualPayment(form(VALID));

      expect(h.state.updates).toHaveLength(1);
      expect(h.state.updates[0]?.values).toMatchObject({ status: "active", role: "member" });
      expect(boundValues(h.state.updates[0]?.condition)).toEqual(expect.arrayContaining(["payer-1", "org-1"]));
    });

    it("activates the recipient rather than the payer", async () => {
      h.state.paymentStatus = "paid";

      await recordManualPayment(form({ ...VALID, paid_for_user_id: "member-2" }));

      // Activating the payer would promote someone who may not have paid their own dues.
      expect(boundValues(h.state.updates[0]?.condition)).toContain("member-2");
    });

    it("leaves a partially paid member alone", async () => {
      h.state.paymentStatus = "unpaid";

      await recordManualPayment(form(VALID));

      expect(h.state.updates).toHaveLength(0);
    });

    it("does not promote an event-year member on the annual ledger's owed = 0", async () => {
      // The annual ledger sees no event fee assignment, so owed = 0 and any payment reads paid.
      // The event still has a balance; promotion must follow the event.
      h.state.scope = { year: 2026, eventId: "event-1" };
      h.state.paymentStatus = "paid";
      h.state.eventPaymentStatus = "partial";

      const result = await recordManualPayment(form(VALID));

      expect(result.success).toBe(true);
      expect(h.state.updates).toHaveLength(0);
    });

    it("promotes an event-year member once the event balance is paid", async () => {
      h.state.scope = { year: 2026, eventId: "event-1" };
      h.state.eventPaymentStatus = "paid";

      await recordManualPayment(form(VALID));

      expect(h.state.updates[0]?.values).toMatchObject({ status: "active", role: "member" });
    });

    it.each([
      ["pending", "pending"],
      ["already active", "active"],
    ])("does not activate a %s profile", async (_label, status) => {
      h.state.profile = { status };
      h.state.paymentStatus = "paid";

      const result = await recordManualPayment(form(VALID));

      expect(result.success).toBe(true);
      expect(h.state.updates).toHaveLength(0);
    });
  });
});
