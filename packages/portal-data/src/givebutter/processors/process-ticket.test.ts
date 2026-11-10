import { afterEach, describe, expect, it, vi } from "vitest";

interface EqCondition {
  type: "eq";
  left: unknown;
  right: unknown;
}
interface IsNullCondition {
  type: "isNull";
  left: unknown;
}
interface AndCondition {
  type: "and";
  conditions: Condition[];
}
type Condition = EqCondition | IsNullCondition | AndCondition;

const schemaMock = vi.hoisted(() => ({
  profiles: { id: "profiles.id", email: "profiles.email", orgId: "profiles.orgId", status: "profiles.status" },
  payments: {
    id: "payments.id",
    orgId: "payments.orgId",
    givebutterTransactionId: "payments.givebutterTransactionId",
    paymentStatus: "payments.paymentStatus",
  },
  duesPayments: {
    id: "duesPayments.id",
    paymentId: "duesPayments.paymentId",
    description: "duesPayments.description",
    givebutterTicketId: "duesPayments.givebutterTicketId",
    orgId: "duesPayments.orgId",
  },
  feeTiers: { id: "feeTiers.id", name: "feeTiers.name", year: "feeTiers.year", orgId: "feeTiers.orgId" },
  memberDuesStatus: {
    userId: "memberDuesStatus.userId",
    orgId: "memberDuesStatus.orgId",
    year: "memberDuesStatus.year",
    hasPaidBaseDues: "memberDuesStatus.hasPaidBaseDues",
  },
  eventMemberDuesStatus: {
    orgId: "eventMemberDuesStatus.orgId",
    eventId: "eventMemberDuesStatus.eventId",
    userId: "eventMemberDuesStatus.userId",
    hasPaidBaseDues: "eventMemberDuesStatus.hasPaidBaseDues",
  },
  applications: {
    status: "applications.status",
    userId: "applications.userId",
    year: "applications.year",
    orgId: "applications.orgId",
  },
}));

const drizzleMock = vi.hoisted(() => ({
  and: vi.fn((...conditions: Condition[]): Condition => ({ type: "and", conditions })),
  eq: vi.fn((left: unknown, right: unknown): Condition => ({ type: "eq", left, right })),
  isNull: vi.fn((left: unknown): Condition => ({ type: "isNull", left })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    type: "sql",
    text: strings.join("?"),
    values,
  })),
}));

/** True for the Gmail dot-variant fallback query (email-match.ts), false for the exact one. */
const isVariantQuery = (condition: unknown): boolean => JSON.stringify(condition).includes("split_part");

vi.mock("@playa-os/db/schema", () => schemaMock);
// Stand-in for the lifecycle gate (its own rules live in payments/dues-scope.test.ts): it promotes
// through the processor's transaction when the scope's dues view row reports base dues paid, so these
// tests keep checking which attendee each delivery order reaches (playa-0i3qp.11.28).
vi.mock("../../payments/dues-scope", () => ({
  applyProfileLifecycle: vi.fn(
    async (
      tx: {
        select: (cols?: unknown) => { from: (t: unknown) => { where: (c?: never) => Promise<unknown[]> } };
        update: (t: unknown) => { set: (v: Record<string, unknown>) => { where: (c?: never) => Promise<unknown> } };
      },
      _orgId: string,
      scope: { eventId?: string },
    ) => {
      const view = scope.eventId ? schemaMock.eventMemberDuesStatus : schemaMock.memberDuesStatus;
      const [row] = (await tx.select().from(view).where()) as { hasPaidBaseDues?: boolean }[];
      if (row?.hasPaidBaseDues !== true) return false;
      await tx.update(schemaMock.profiles).set({ status: "active", role: "member" }).where();
      return true;
    },
  ),
}));
const linkInboxRefunds = vi.hoisted(() => vi.fn());
vi.mock("../../payments/refund-inbox", () => ({ linkInboxRefundsToPayment: linkInboxRefunds }));
vi.mock("drizzle-orm", () => drizzleMock);
// Campaign attribution is unit-tested in dues-helpers.test.ts; here it is controlled per test.
// Default: no campaign, i.e. legacy annual activity.
const resolveAttribution = vi.hoisted(() => vi.fn(async () => ({ eventId: null as string | null, unresolved: false })));
vi.mock("./dues-helpers", async (importActual) => ({
  ...(await importActual<typeof import("./dues-helpers")>()),
  resolveGivebutterCampaignAttribution: resolveAttribution,
}));

import { applyProfileLifecycle } from "../../payments/dues-scope";
import { ATTENDEE_AMBIGUOUS_ERROR, PAYMENT_ORG_MISMATCH_ERROR, processGivebutterTicket } from "./process-ticket";

interface TableRow {
  id?: string;
  [key: string]: unknown;
}

interface MockConfig {
  /** Returned by the exact-email attendee lookup. */
  attendee?: { id: string; status: string };
  /** Returned by the Gmail dot-variant fallback lookup. */
  attendeeVariants?: { id: string; status: string }[];
  payment?: { id: string; orgId: string };
  insertedPayment?: { id: string; orgId: string };
  /** Returned by the FOR UPDATE re-read; defaults to the found or inserted payment. */
  lockedPayment?: { id: string; orgId: string; paymentStatus: string };
  /** Make the FOR UPDATE re-read return no row. */
  lockedPaymentMissing?: boolean;
  feeTier?: { id: string };
  existingByTicket?: { id: string };
  claimed?: TableRow[];
  duesStatus?: { hasPaidBaseDues: boolean };
  /** Returned by the event dues status view for event-attributed tickets. */
  eventDuesStatus?: { hasPaidBaseDues: boolean };
  application?: { status: string };
}

function flattenEqConditions(condition: Condition): EqCondition[] {
  if (condition.type === "eq") return [condition];
  if (condition.type === "isNull") return [];
  return condition.conditions.flatMap(flattenEqConditions);
}
function expectConditionIncludes(condition: Condition, left: unknown, right: unknown): void {
  expect(flattenEqConditions(condition)).toContainEqual({ type: "eq", left, right });
}

function createDbMock(config: MockConfig) {
  const inserts: { table: unknown; values: Record<string, unknown> }[] = [];
  const updates: { table: unknown; values: Record<string, unknown>; where: Condition }[] = [];
  const selects: { table: unknown; where: Condition }[] = [];

  const selectRowsFor = (table: unknown, where: Condition): TableRow[] => {
    if (table === schemaMock.profiles) {
      if (isVariantQuery(where)) return config.attendeeVariants ?? [];
      return config.attendee ? [config.attendee] : [];
    }
    if (table === schemaMock.payments) {
      if (config.lockedPaymentMissing) return [];
      const row = config.lockedPayment ?? config.payment ?? config.insertedPayment;
      return row ? [row] : [];
    }
    if (table === schemaMock.feeTiers) return config.feeTier ? [config.feeTier] : [];
    if (table === schemaMock.duesPayments) return config.existingByTicket ? [config.existingByTicket] : [];
    if (table === schemaMock.memberDuesStatus) return config.duesStatus ? [config.duesStatus] : [];
    if (table === schemaMock.eventMemberDuesStatus) return config.eventDuesStatus ? [config.eventDuesStatus] : [];
    if (table === schemaMock.applications) return config.application ? [config.application] : [];
    return [];
  };

  // Awaitable thenable that also supports `.limit()` (resolveTierDues chains `.limit(1)`).
  // Real Promises (awaitable) with the builder chain attached, so `await select().from().where()`
  // and `select().from().where().limit()` both work without defining a `then` property.
  const rowLocks: string[] = [];
  const awaitableRows = (rows: TableRow[]) =>
    Object.assign(Promise.resolve(rows), {
      limit: () => Promise.resolve(rows),
      // lockPaymentRow chains `.for("update")`.
      for: (mode: string) => {
        rowLocks.push(mode);
        return Promise.resolve(rows);
      },
    });

  const tx = {
    query: {
      payments: {
        findFirst: vi.fn(() => Promise.resolve(config.payment)),
      },
    },
    select: vi.fn((_cols: unknown) => ({
      from: (table: unknown) => ({
        where: (where: Condition) => {
          selects.push({ table, where });
          return awaitableRows(selectRowsFor(table, where));
        },
      }),
    })),
    // pg_advisory_xact_lock (transaction-lock.ts); rows come back as a plain array.
    execute: vi.fn(() => Promise.resolve([])),
    insert: vi.fn((table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserts.push({ table, values });
        const rows = table === schemaMock.payments && config.insertedPayment ? [config.insertedPayment] : [];
        // onConflictDoNothing is itself awaitable (dues insert) and also exposes returning (payment insert).
        return Object.assign(Promise.resolve(undefined), {
          onConflictDoNothing: () => Object.assign(Promise.resolve(rows), { returning: () => Promise.resolve(rows) }),
        });
      },
    })),
    update: vi.fn((table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: (where: Condition) => {
          updates.push({ table, values, where });
          const rows = table === schemaMock.duesPayments ? (config.claimed ?? []) : [];
          return Object.assign(Promise.resolve(undefined), { returning: () => Promise.resolve(rows) });
        },
      }),
    })),
  };

  const db = {
    transaction: vi.fn(async (callback: (txArg: typeof tx) => Promise<unknown>) => callback(tx)),
  };

  return { db: db as never, tx, inserts, updates, selects, rowLocks };
}

const TICKET = {
  event: "ticket.created" as const,
  data: {
    id: "ticket-1",
    email: "attendee@example.com",
    price: 250,
    title: "Donation",
    created_at: "2026-08-29T12:00:00.000Z",
    transaction_id: "txn-1",
  },
};

describe("processGivebutterTicket", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("does not overwrite an existing payment — finds it and never inserts/updates payments", async () => {
    const { db, inserts, updates } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
    });

    await expect(processGivebutterTicket({ db }, TICKET, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
      category: "donation",
    });

    expect(inserts.some((c) => c.table === schemaMock.payments)).toBe(false);
    expect(updates.some((c) => c.table === schemaMock.payments)).toBe(false);
  });

  it("inserts a pending payment scoped to the org when none exists yet", async () => {
    const { db, inserts } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: undefined,
      insertedPayment: { id: "payment-2", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
    });

    await expect(processGivebutterTicket({ db }, TICKET, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
      category: "donation",
    });

    const paymentInsert = inserts.find((c) => c.table === schemaMock.payments);
    expect(paymentInsert?.values).toMatchObject({
      orgId: "org-1",
      userId: "profile-1",
      givebutterTransactionId: "txn-1",
      paymentStatus: "pending",
    });
  });

  // #1954 review: after linking an account whose existing profile email differs from the ticket,
  // the receiver re-processes by profile id so the dues are not acked away as attendee-not-found.
  it("records against a caller-resolved profile id without matching the ticket email", async () => {
    const { db, inserts, selects } = createDbMock({
      attendee: { id: "profile-linked", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [],
    });

    await expect(
      processGivebutterTicket({ db }, TICKET, "org-1", { attendeeProfileId: "profile-linked" }),
    ).resolves.toMatchObject({ success: true, userId: "profile-linked" });

    const profileLookup = selects.find((s) => s.table === schemaMock.profiles);
    expectConditionIncludes(profileLookup?.where ?? { type: "and", conditions: [] }, "profiles.id", "profile-linked");
    expectConditionIncludes(profileLookup?.where ?? { type: "and", conditions: [] }, "profiles.orgId", "org-1");
    expect(flattenEqConditions(profileLookup?.where ?? { type: "and", conditions: [] })).not.toContainEqual(
      expect.objectContaining({ left: "profiles.email" }),
    );
    expect(inserts.find((c) => c.table === schemaMock.duesPayments)?.values).toMatchObject({
      userId: "profile-linked",
    });
  });

  it("reports attendee-not-found when the caller-resolved profile is not in the org", async () => {
    const { db, inserts } = createDbMock({ attendee: undefined, payment: { id: "payment-1", orgId: "org-1" } });

    await expect(
      processGivebutterTicket({ db }, TICKET, "org-1", { attendeeProfileId: "profile-elsewhere" }),
    ).resolves.toEqual({ success: false, error: "Profile not found for attendee" });
    expect(inserts).toHaveLength(0);
  });

  it("returns an error and records nothing when the attendee is unknown", async () => {
    const { db, inserts, updates } = createDbMock({ attendee: undefined });

    await expect(processGivebutterTicket({ db }, TICKET, "org-1")).resolves.toEqual({
      success: false,
      error: "Profile not found for attendee",
    });

    expect(inserts).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });

  // PLA-1186: a ticket and its transaction, or two deliveries of either, must serialize.
  it("takes the advisory lock on the ticket's transaction id before reading anything", async () => {
    const { db, tx } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
    });
    await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(tx.execute).toHaveBeenCalledTimes(1);
    expect(tx.execute.mock.invocationCallOrder[0]).toBeLessThan(tx.select.mock.invocationCallOrder[0] ?? 0);
    // Same key as the payment processor locks on, so ticket + transaction serialize too.
    expect(tx.execute).toHaveBeenCalledWith(expect.objectContaining({ values: ["givebutter-transaction:txn-1"] }));
  });

  // WAFW-462: the dotted variant must record against the real member, not signal "unknown"
  // (which would make the receiver create a phantom).
  it("resolves a Gmail dot-variant attendee to the existing member", async () => {
    const { db, inserts } = createDbMock({
      attendee: undefined,
      attendeeVariants: [{ id: "profile-real", status: "active" }],
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [],
    });
    const dotted = { ...TICKET, data: { ...TICKET.data, email: "at.tendee@gmail.com" } };
    await expect(processGivebutterTicket({ db }, dotted, "org-1")).resolves.toMatchObject({
      success: true,
      userId: "profile-real",
    });
    expect(inserts.find((c) => c.table === schemaMock.duesPayments)?.values).toMatchObject({ userId: "profile-real" });
  });

  it("prefers an exact email match over dot-variants", async () => {
    const { db } = createDbMock({
      attendee: { id: "profile-exact", status: "active" },
      attendeeVariants: [
        { id: "profile-a", status: "active" },
        { id: "profile-b", status: "active" },
      ],
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
    });
    const dotted = { ...TICKET, data: { ...TICKET.data, email: "at.tendee@gmail.com" } };
    await expect(processGivebutterTicket({ db }, dotted, "org-1")).resolves.toMatchObject({ userId: "profile-exact" });
  });

  it("refuses an attendee email matching several profiles and writes nothing", async () => {
    const { db, inserts, updates } = createDbMock({
      attendee: undefined,
      attendeeVariants: [
        { id: "profile-a", status: "active" },
        { id: "profile-b", status: "approved" },
      ],
      payment: { id: "payment-1", orgId: "org-1" },
    });
    const dotted = { ...TICKET, data: { ...TICKET.data, email: "at.tendee@gmail.com" } };
    await expect(processGivebutterTicket({ db }, dotted, "org-1")).resolves.toEqual({
      success: false,
      error: ATTENDEE_AMBIGUOUS_ERROR,
    });
    expect(inserts).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });

  it("acks without writing when the transaction id belongs to another org", async () => {
    const { db, inserts, updates } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-x", orgId: "org-OTHER" },
    });

    await expect(processGivebutterTicket({ db }, TICKET, "org-1")).resolves.toEqual({
      success: false,
      error: PAYMENT_ORG_MISMATCH_ERROR,
    });

    expect(inserts).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });

  // #1954 review: a refund that committed before this ticket must not leave a live dues line
  // on a refunded payment. The status is read under the row lock the refund RPC also takes.
  it("fails (retryable) without writing dues when the locked payment row is missing", async () => {
    const { db, inserts, updates } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      lockedPaymentMissing: true,
      claimed: [],
    });

    await expect(processGivebutterTicket({ db }, TICKET, "org-1")).resolves.toEqual({
      success: false,
      error: "Failed to find or create payment for transaction",
    });
    expect(inserts.some((c) => c.table === schemaMock.duesPayments)).toBe(false);
    expect(updates).toHaveLength(0);
  });

  it("records a new dues line as refunded when its payment was refunded first", async () => {
    const { db, inserts, rowLocks } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      lockedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "refunded" },
      claimed: [],
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(rowLocks).toEqual(["update"]);
    expect(inserts.find((c) => c.table === schemaMock.duesPayments)?.values).toMatchObject({ refunded: true });
  });

  it("records a new dues line unrefunded when its payment is live", async () => {
    const { db, inserts } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      lockedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
      claimed: [],
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(inserts.find((c) => c.table === schemaMock.duesPayments)?.values).toMatchObject({ refunded: false });
  });

  it("inserts a fresh dues line when no unlinked placeholder is claimed", async () => {
    const { db, inserts } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [],
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    const duesInsert = inserts.find((c) => c.table === schemaMock.duesPayments);
    expect(duesInsert?.values).toMatchObject({
      orgId: "org-1",
      paymentId: "payment-1",
      userId: "profile-1",
      itemType: "ticket",
      givebutterTicketId: "ticket-1",
      year: 2026,
    });
  });

  it("resolves the fee tier for tier dues and preserves the specific dues type", async () => {
    const { db, inserts, selects } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      feeTier: { id: "ft-1" },
      claimed: [],
    });

    await processGivebutterTicket({ db }, { ...TICKET, data: { ...TICKET.data, title: "Base Dues 2026" } }, "org-1");

    const duesInsert = inserts.find((c) => c.table === schemaMock.duesPayments);
    expect(duesInsert?.values).toMatchObject({ duesType: "base_dues", feeTierId: "ft-1", category: "base_dues" });
    // D2: the base tier's fee_tiers name is `base_dues` itself, not the suffix-stripped `base`.
    const tierLookup = selects.find((s) => s.table === schemaMock.feeTiers);
    expect(tierLookup).toBeDefined();
    if (tierLookup) expectConditionIncludes(tierLookup.where, schemaMock.feeTiers.name, "base_dues");
  });

  it("resolves the fee tier for a non-base tier and keeps the specific dues type", async () => {
    const { db, inserts, selects } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      feeTier: { id: "ft-supporter" },
      claimed: [],
    });

    await processGivebutterTicket(
      { db },
      { ...TICKET, data: { ...TICKET.data, title: "Supporter Dues 2026" } },
      "org-1",
    );

    const duesInsert = inserts.find((c) => c.table === schemaMock.duesPayments);
    expect(duesInsert?.values).toMatchObject({ duesType: "supporter_dues", feeTierId: "ft-supporter" });
    const tierLookup = selects.find((s) => s.table === schemaMock.feeTiers);
    if (tierLookup) expectConditionIncludes(tierLookup.where, schemaMock.feeTiers.name, "supporter");
    expect(tierLookup).toBeDefined();
  });

  it("auto-activates an approved attendee once base dues are covered", async () => {
    const { db, updates } = createDbMock({
      attendee: { id: "profile-1", status: "approved" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
      duesStatus: { hasPaidBaseDues: true },
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    const activation = updates.find((c) => c.table === schemaMock.profiles);
    expect(activation?.values).toEqual({ status: "active", role: "member" });
    // The gate writes the org-scoped update (review on #1032); its WHERE is tested in dues-scope.test.ts.
    expect(vi.mocked(applyProfileLifecycle)).toHaveBeenCalledWith(expect.anything(), "org-1", expect.any(Object), {
      action: "givebutterTicketActivation",
      memberId: "profile-1",
      to: "active",
    });
  });

  it("records dues but does not activate a pending (not-yet-approved) attendee (PLA-1068)", async () => {
    const { db, updates } = createDbMock({
      attendee: { id: "profile-1", status: "pending" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
      duesStatus: { hasPaidBaseDues: true },
    });

    const result = await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(result).toEqual({ success: true, userId: "profile-1", category: expect.any(String) });
    expect(updates.some((c) => c.table === schemaMock.profiles)).toBe(false);
  });

  it("activates an event ticket from the event's dues status, scoped by org, event and attendee", async () => {
    resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
    const { db, updates, selects } = createDbMock({
      attendee: { id: "profile-1", status: "approved" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
      // Annual status says unpaid; only the event view may decide for an event ticket.
      duesStatus: { hasPaidBaseDues: false },
      eventDuesStatus: { hasPaidBaseDues: true },
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    const statusRead = selects.find((c) => c.table === schemaMock.eventMemberDuesStatus);
    expectConditionIncludes(
      statusRead?.where ?? { type: "and", conditions: [] },
      "eventMemberDuesStatus.orgId",
      "org-1",
    );
    expectConditionIncludes(
      statusRead?.where ?? { type: "and", conditions: [] },
      "eventMemberDuesStatus.eventId",
      "event-1",
    );
    expectConditionIncludes(
      statusRead?.where ?? { type: "and", conditions: [] },
      "eventMemberDuesStatus.userId",
      "profile-1",
    );
    expect(selects.some((c) => c.table === schemaMock.memberDuesStatus)).toBe(false);
    expect(updates.find((c) => c.table === schemaMock.profiles)?.values).toEqual({ status: "active", role: "member" });
  });

  it("does not activate from annual dues when the event ticket's event dues are unpaid", async () => {
    resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
    const { db, updates } = createDbMock({
      attendee: { id: "profile-1", status: "approved" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
      duesStatus: { hasPaidBaseDues: true },
      eventDuesStatus: { hasPaidBaseDues: false },
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(updates.some((c) => c.table === schemaMock.profiles)).toBe(false);
  });

  it("never activates from an unresolved campaign line and reads no dues status", async () => {
    resolveAttribution.mockResolvedValueOnce({ eventId: null, unresolved: true });
    const { db, updates, selects } = createDbMock({
      attendee: { id: "profile-1", status: "approved" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
      duesStatus: { hasPaidBaseDues: true },
      eventDuesStatus: { hasPaidBaseDues: true },
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(updates.some((c) => c.table === schemaMock.profiles)).toBe(false);
    expect(
      selects.some((c) => c.table === schemaMock.memberDuesStatus || c.table === schemaMock.eventMemberDuesStatus),
    ).toBe(false);
  });

  it("keeps a ticket that arrives before transaction.succeeded unresolved and never activates from unrelated dues", async () => {
    // Ticket wins the race: no payment yet, so the processor inserts a pending one with no campaign.
    const { db, inserts, updates, selects } = createDbMock({
      attendee: { id: "profile-1", status: "approved" },
      insertedPayment: { id: "payment-1", orgId: "org-1" },
      lockedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "pending" },
      // Unrelated prior annual dues would otherwise satisfy the activation check.
      duesStatus: { hasPaidBaseDues: true },
      eventDuesStatus: { hasPaidBaseDues: true },
    });

    const result = await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(result).toEqual({ success: true, userId: "profile-1", category: expect.any(String) });
    expect(resolveAttribution).not.toHaveBeenCalled();
    const duesLine = inserts.find((c) => c.table === schemaMock.duesPayments)?.values;
    expect(duesLine).toMatchObject({ eventId: null, year: null });
    expect(duesLine?.feeTierId).toBeUndefined();
    expect(selects.some((c) => c.table === schemaMock.feeTiers)).toBe(false);
    expect(
      selects.some((c) => c.table === schemaMock.memberDuesStatus || c.table === schemaMock.eventMemberDuesStatus),
    ).toBe(false);
    expect(updates.some((c) => c.table === schemaMock.profiles)).toBe(false);
  });

  it("keeps a settled payment without a campaign on the legacy annual path", async () => {
    const { db, updates } = createDbMock({
      attendee: { id: "profile-1", status: "approved" },
      payment: { id: "payment-1", orgId: "org-1" },
      lockedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
      claimed: [{ id: "dues-1" }],
      duesStatus: { hasPaidBaseDues: true },
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(resolveAttribution).toHaveBeenCalledWith(expect.anything(), undefined, "org-1");
    expect(updates.find((c) => c.table === schemaMock.profiles)?.values).toEqual({ status: "active", role: "member" });
  });

  it("does not re-activate an already-active attendee", async () => {
    const { db, updates } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      claimed: [{ id: "dues-1" }],
      duesStatus: { hasPaidBaseDues: true },
    });

    await processGivebutterTicket({ db }, TICKET, "org-1");

    expect(updates.some((c) => c.table === schemaMock.profiles)).toBe(false);
  });
});
