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
  payments: { id: "payments.id", orgId: "payments.orgId", givebutterTransactionId: "payments.givebutterTransactionId" },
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
}));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("drizzle-orm", () => drizzleMock);

import { PAYMENT_ORG_MISMATCH_ERROR, processGivebutterTicket } from "./process-ticket";

interface TableRow {
  id?: string;
  [key: string]: unknown;
}

interface MockConfig {
  attendee?: { id: string; status: string };
  payment?: { id: string; orgId: string };
  insertedPayment?: { id: string; orgId: string };
  feeTier?: { id: string };
  existingByTicket?: { id: string };
  claimed?: TableRow[];
  duesStatus?: { hasPaidBaseDues: boolean };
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

  const selectRowsFor = (table: unknown): TableRow[] => {
    if (table === schemaMock.profiles) return config.attendee ? [config.attendee] : [];
    if (table === schemaMock.feeTiers) return config.feeTier ? [config.feeTier] : [];
    if (table === schemaMock.duesPayments) return config.existingByTicket ? [config.existingByTicket] : [];
    if (table === schemaMock.memberDuesStatus) return config.duesStatus ? [config.duesStatus] : [];
    if (table === schemaMock.applications) return config.application ? [config.application] : [];
    return [];
  };

  // Awaitable thenable that also supports `.limit()` (resolveTierDues chains `.limit(1)`).
  // Real Promises (awaitable) with the builder chain attached, so `await select().from().where()`
  // and `select().from().where().limit()` both work without defining a `then` property.
  const awaitableRows = (rows: TableRow[]) =>
    Object.assign(Promise.resolve(rows), { limit: () => Promise.resolve(rows) });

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
          return awaitableRows(selectRowsFor(table));
        },
      }),
    })),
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

  return { db: db as never, inserts, updates, selects };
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

  it("returns an error and records nothing when the attendee is unknown", async () => {
    const { db, inserts, updates } = createDbMock({ attendee: undefined });

    await expect(processGivebutterTicket({ db }, TICKET, "org-1")).resolves.toEqual({
      success: false,
      error: "Profile not found for attendee",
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
    const { db, inserts } = createDbMock({
      attendee: { id: "profile-1", status: "active" },
      payment: { id: "payment-1", orgId: "org-1" },
      feeTier: { id: "ft-1" },
      claimed: [],
    });

    await processGivebutterTicket({ db }, { ...TICKET, data: { ...TICKET.data, title: "Base Dues 2026" } }, "org-1");

    const duesInsert = inserts.find((c) => c.table === schemaMock.duesPayments);
    expect(duesInsert?.values).toMatchObject({ duesType: "base_dues", feeTierId: "ft-1", category: "base_dues" });
  });

  it("resolves the fee tier for a non-base tier and keeps the specific dues type", async () => {
    const { db, inserts } = createDbMock({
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
    expectConditionIncludes(activation?.where ?? { type: "and", conditions: [] }, "profiles.id", "profile-1");
    // Activation update is org-scoped (review on #1032).
    expectConditionIncludes(activation?.where ?? { type: "and", conditions: [] }, "profiles.orgId", "org-1");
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
