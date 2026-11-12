import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  profile: vi.fn(),
  lifecycle: vi.fn(),
  payment: vi.fn(),
  transaction: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  verify: vi.fn(),
  secrets: vi.fn(),
  tier: vi.fn(),
  campYear: vi.fn(),
  org: vi.fn(),
  sendEmail: vi.fn(),
  event: vi.fn(),
  rentalLocks: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: m.profile },
      payments: { findFirst: m.payment },
      campYears: { findFirst: m.campYear },
      organizations: { findFirst: m.org },
      events: { findFirst: m.event },
    },
    select: m.select,
    transaction: m.transaction,
  },
}));
vi.mock("../givebutter/credentials", () => ({ getGivebutterSecrets: m.secrets }));
vi.mock("../givebutter/verify-refund", () => ({ requireVerifiedGivebutterRefund: m.verify }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("../email/client", () => ({ sendEmail: m.sendEmail }));
const push = vi.hoisted(() => ({ sendPush: vi.fn() }));
vi.mock("../notifications/push", () => push);
vi.mock("../email/templates/payment-reminder", () => ({
  PaymentReminderEmail: (props: Record<string, unknown>) => ({ props }),
}));
vi.mock("./dues-scope", () => ({ applyProfileLifecycle: m.lifecycle }));
vi.mock("./refund-rental-locks", () => ({ lockRefundedRentalWindows: m.rentalLocks }));
const locks = vi.hoisted(() => ({ log: [] as string[], member: vi.fn() }));
vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: async (_tx: unknown, orgId: string) => {
    locks.log.push(`org ${orgId}`);
  },
}));
vi.mock("../shelters/profile-lock", async () => {
  const { ProfileIdSet } = await import("../shared/profile-id-set");
  return {
    // One statement locks every id in id order (lockShelterProfiles); the mock returns the ids found.
    lockShelterProfiles: async (_tx: unknown, orgId: string, profileIds: readonly string[]) => {
      const ids = [...new ProfileIdSet(profileIds)].sort();
      locks.log.push(`profiles ${orgId} ${ids.join(",")}`);
      const found = await Promise.all(ids.map((id) => locks.member(id)));
      return new ProfileIdSet(found.filter((id): id is string => Boolean(id)));
    },
  };
});
const { applyAdminPaymentOperation, requireFinanceProfile } = await import("./admin");
const { bikeRentals, duesPayments, eventParticipations, feeAssignments, profiles, scholarships } = await import(
  "@playa-os/db/schema"
);
const { eventUserPaymentStatus } = await import("@playa-os/db/schema/views");
function query(rows: unknown[]) {
  const c = {
    from: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn().mockResolvedValue(rows),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle is thenable
    then: (resolve: (v: unknown) => void) => resolve(rows),
  };
  for (const fn of [c.from, c.where, c.for, c.orderBy]) fn.mockReturnValue(c);
  return c;
}
beforeEach(() => {
  vi.resetAllMocks();
  m.lifecycle.mockResolvedValue(true);
  m.profile.mockResolvedValue({ id: "member", role: "member", adminRoles: ["finance"], status: "active" });
  m.event.mockResolvedValue({ status: "published" });
  locks.log.length = 0;
  locks.member.mockImplementation(async (id: string) => id);
  m.transaction.mockImplementation((callback) =>
    callback({
      select: m.select,
      insert: m.insert,
      update: m.update,
      query: { profiles: { findFirst: m.profile }, feeTiers: { findFirst: m.tier } },
    }),
  );
});
it("allows active finance-capable members without requiring broad admin", async () => {
  await expect(requireFinanceProfile("org", "member")).resolves.toBeUndefined();
  const condition = m.profile.mock.calls[0][0].where;
  expect(new PgDialect().sqlToQuery(condition).params).toEqual(expect.arrayContaining(["org", "member"]));
});
it.each([
  { role: "admin", adminRoles: [], status: "active" },
  { role: "member", adminRoles: ["finance"], status: "inactive" },
])("denies profiles without active finance capability", async (profile) => {
  m.profile.mockResolvedValue(profile);
  await expect(requireFinanceProfile("org", "member")).rejects.toMatchObject({ code: "FORBIDDEN" });
});
it("refuses a manual payment with an out-of-tenant recipient before any write", async () => {
  m.campYear.mockResolvedValue({ year: 2027 });
  m.select.mockReturnValue(query([{ id: "payer", status: "active" }]));
  await expect(
    applyAdminPaymentOperation(
      "org",
      "admin",
      {
        action: "manual_payment",
        payerId: "payer",
        paidForUserId: "foreign",
        amount: 50,
        method: "cash",
      },
      { year: 2027 },
    ),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(m.insert).not.toHaveBeenCalled();
});
// playa-0i3qp.29: the annual functions exclude event rows, so an event year records and checks the event ledger.
function manualPaymentWrites() {
  const values = vi.fn();
  m.insert.mockReturnValue({
    values: (row: unknown) => {
      values(row);
      return Object.assign(Promise.resolve(undefined), { returning: vi.fn().mockResolvedValue([{ id: "pay" }]) });
    },
  });
  const set = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
  m.update.mockReturnValue({ set });
  return { values, set };
}
it("records an event year's manual payment on the event and asks the lifecycle gate for that event", async () => {
  m.select.mockReturnValue(query([{ id: "member", status: "approved" }]));
  const { values, set } = manualPaymentWrites();

  await applyAdminPaymentOperation(
    "org",
    "admin",
    { action: "manual_payment", payerId: "member", amount: 50, method: "cash" },
    { year: 2027, eventId: "event-1" },
  );

  expect(values).toHaveBeenLastCalledWith(
    expect.objectContaining({ eventId: "event-1", year: null, userId: "member" }),
  );
  expect(m.lifecycle).toHaveBeenCalledWith(
    expect.anything(),
    "org",
    { year: 2027, eventId: "event-1" },
    { action: "recordManualPayment", memberId: "member", to: "active" },
  );
  // The gate owns the profile write (playa-0i3qp.11.28); the writer never updates the row itself.
  expect(set).not.toHaveBeenCalled();
});
it("locks the organization before the member profiles in a manual payment", async () => {
  m.select.mockImplementation(() => {
    locks.log.push("profiles");
    return query([{ id: "member", status: "approved" }]);
  });
  manualPaymentWrites();

  await applyAdminPaymentOperation(
    "org",
    "admin",
    { action: "manual_payment", payerId: "member", amount: 50, method: "cash" },
    { year: 2027, eventId: "event-1" },
  );

  // An admin member edit holds the org FOR UPDATE before it locks a profile (playa-0i3qp.11.28).
  expect(locks.log.slice(0, 2)).toEqual(["org org", "profiles"]);
});
it("refuses an event year's manual payment for a non-participant before any write", async () => {
  m.select.mockReturnValueOnce(query([{ id: "member", status: "approved" }])).mockReturnValueOnce(query([]));
  const { values } = manualPaymentWrites();

  await expect(
    applyAdminPaymentOperation(
      "org",
      "admin",
      { action: "manual_payment", payerId: "member", amount: 50, method: "cash" },
      { year: 2027, eventId: "event-1" },
    ),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  expect(values).not.toHaveBeenCalled();
});
it("records an annual year's manual payment on the year and asks the lifecycle gate for that year", async () => {
  m.campYear.mockResolvedValue({ year: 2027 });
  m.select.mockReturnValue(query([{ id: "member", status: "approved" }]));
  const { values } = manualPaymentWrites();

  await applyAdminPaymentOperation(
    "org",
    "admin",
    { action: "manual_payment", payerId: "member", amount: 50, method: "cash" },
    { year: 2027 },
  );

  expect(values).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: null, year: 2027 }));
  expect(m.lifecycle).toHaveBeenCalledWith(
    expect.anything(),
    "org",
    { year: 2027 },
    { action: "recordManualPayment", memberId: "member", to: "active" },
  );
});
// playa-0i3qp.11.3.16: profiles.status is org-wide, so a payment toward a past event promotes no one.
it("records a manual payment on a non-current ledger without promoting the member", async () => {
  m.campYear.mockResolvedValue({ year: 2025 });
  m.select.mockReturnValue(query([{ id: "member", status: "approved" }]));
  m.lifecycle.mockResolvedValue(false);
  const { values, set } = manualPaymentWrites();

  await applyAdminPaymentOperation(
    "org",
    "admin",
    { action: "manual_payment", payerId: "member", amount: 50, method: "cash" },
    { year: 2025 },
  );

  expect(values).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: null, year: 2025 }));
  expect(m.lifecycle).toHaveBeenCalledWith(
    expect.anything(),
    "org",
    { year: 2025 },
    {
      action: "recordManualPayment",
      memberId: "member",
      to: "active",
    },
  );
  expect(set).not.toHaveBeenCalled();
});
it("uses fee tier year rather than server calendar year", async () => {
  m.tier.mockResolvedValue({ id: "tier", year: 2028 });
  const values = vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) });
  m.insert.mockReturnValue({ values });
  await applyAdminPaymentOperation("org", "admin", {
    action: "assign_fee",
    memberId: "member",
    feeTierId: "tier",
    feeType: "base",
  });
  expect(values).toHaveBeenCalledWith(
    expect.objectContaining({ orgId: "org", userId: "member", year: 2028, assignedBy: "admin" }),
  );
});
it("verifies provider refunds before any local write", async () => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: "txn" });
  m.secrets.mockResolvedValue({ apiKey: "mock" });
  m.verify.mockRejectedValue(new Error("Provider shows no refund"));
  await expect(applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" })).rejects.toThrow(
    "Provider shows no refund",
  );
  expect(m.transaction).not.toHaveBeenCalled();
});
it("resets the dues recipient's scholarship, not the payer's, when a payment covered someone else", async () => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: null });
  // The locked payment, then no reversal against it.
  m.select
    .mockReturnValueOnce(query([{ id: "pay", paymentStatus: "succeeded", userId: "payer", amount: "250" }]))
    .mockReturnValue(query([]));
  m.profile.mockResolvedValue({ id: "payer", name: "Payer", email: "payer@example.com" });
  const updates: { table: unknown; where: unknown }[] = [];
  m.update.mockImplementation((table: unknown) => ({
    set: () => ({
      where: (where: unknown) => {
        updates.push({ table, where });
        return Object.assign(Promise.resolve(undefined), {
          returning: vi.fn().mockResolvedValue([{ userId: "recipient", year: 2027 }]),
        });
      },
    }),
  }));

  await applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" });

  const reset = updates.find((u) => u.table === scholarships);
  expect(reset).toBeDefined();
  const params = new PgDialect().sqlToQuery(reset?.where as never).params;
  expect(params).toEqual(expect.arrayContaining(["org", "recipient", 2027, "used"]));
  expect(params).not.toContain("payer");
});
it("locks a Givebutter payment's rental windows before reopening its rentals (playa-0i3qp.11.128)", async () => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: "gb-1" });
  m.verify.mockResolvedValue({ skipped: true });
  m.select
    .mockReturnValueOnce(
      query([
        { id: "pay", paymentStatus: "succeeded", userId: "payer", amount: "250", givebutterTransactionId: "gb-1" },
      ]),
    )
    .mockReturnValue(query([]));
  m.profile.mockResolvedValue({ id: "payer", name: "Payer", email: "payer@example.com" });
  const order: string[] = [];
  m.rentalLocks.mockImplementation(async () => {
    order.push("locks");
  });
  m.update.mockImplementation((table: unknown) => ({
    set: () => ({
      where: () => {
        if (table === bikeRentals) order.push("rentals");
        return Object.assign(Promise.resolve(undefined), { returning: vi.fn().mockResolvedValue([]) });
      },
    }),
  }));

  await applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" });

  expect(m.rentalLocks).toHaveBeenCalledWith(expect.anything(), "org", "gb-1");
  expect(order).toEqual(["locks", "rentals"]);
});
it("resets only the event's scholarship when the refunded dues line belongs to an event (playa-0i3qp.11.4.6)", async () => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: null });
  // The locked payment, then no reversal against it.
  m.select
    .mockReturnValueOnce(query([{ id: "pay", paymentStatus: "succeeded", userId: "member", amount: "250" }]))
    .mockReturnValue(query([]));
  m.profile.mockResolvedValue({ id: "member", name: "Member", email: "member@example.com" });
  const updates: { table: unknown; where: unknown }[] = [];
  m.update.mockImplementation((table: unknown) => ({
    set: () => ({
      where: (where: unknown) => {
        updates.push({ table, where });
        return Object.assign(Promise.resolve(undefined), {
          returning: vi.fn().mockResolvedValue([{ userId: "member", eventId: "event-1", year: 2027 }]),
        });
      },
    }),
  }));

  await applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" });

  const reset = updates.find((u) => u.table === scholarships);
  const { sql, params } = new PgDialect().sqlToQuery(reset?.where as never);
  expect(params).toEqual(expect.arrayContaining(["org", "member", "event-1", "used"]));
  // The event line names its event, so the year never widens the reset to a sibling event's scholarship.
  expect(params).not.toContain(2027);
  expect(sql).toContain('"scholarships"."event_id" = ');
});
it("resets no scholarship when the refunded payment has no dues lines", async () => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: null });
  // The locked payment, then no reversal against it.
  m.select
    .mockReturnValueOnce(query([{ id: "pay", paymentStatus: "succeeded", userId: "member", amount: "250" }]))
    .mockReturnValue(query([]));
  m.profile.mockResolvedValue({ id: "member", name: "Member", email: "member@example.com" });
  const tables: unknown[] = [];
  m.update.mockImplementation((table: unknown) => ({
    set: () => ({
      where: () => {
        tables.push(table);
        return Object.assign(Promise.resolve(undefined), { returning: vi.fn().mockResolvedValue([]) });
      },
    }),
  }));

  await applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" });

  expect(tables).not.toContain(scholarships);
});
it.each([
  ["a manual refund", { manual: true, refund: true, original_payment_id: "orig" }],
  ["a void", { manual: true, void: true, original_payment_id: "orig" }],
])("refuses to refund %s entry, which would resurrect what it reversed (playa-0i3qp.11.78)", async (_, raw) => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: null });
  m.select.mockReturnValue(
    query([{ id: "pay", paymentStatus: "succeeded", userId: "member", amount: "-250", rawWebhookData: raw }]),
  );
  await expect(applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" })).rejects.toThrow(
    "A refund or void entry cannot itself be refunded",
  );
  expect(m.update).not.toHaveBeenCalled();
});
it("refuses to refund a payment a void or manual refund already reversed (playa-0i3qp.11.78)", async () => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: null });
  m.select
    .mockReturnValueOnce(query([{ id: "pay", paymentStatus: "succeeded", userId: "member", amount: "250" }]))
    .mockReturnValue(query([{ id: "void-1" }]));
  await expect(applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" })).rejects.toThrow(
    "already voided or refunded",
  );
  expect(m.update).not.toHaveBeenCalled();
});
it("does not relink an already-claimed refund event", async () => {
  m.select
    .mockReturnValueOnce(query([{ id: "pay", paymentStatus: "succeeded", userId: "member" }]))
    .mockReturnValueOnce(query([{ id: "refund", paymentId: "other" }]));
  await expect(
    applyAdminPaymentOperation("org", "admin", { action: "link_refund", paymentId: "pay", refundEventId: "refund" }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(m.update).not.toHaveBeenCalled();
});

const EVENT = { year: 2027, eventId: "event-1" };
const manualPayment = {
  action: "manual_payment" as const,
  payerId: "payer",
  paidForUserId: "member",
  amount: 50,
  method: "cash",
};

/** Insert mock: the payment root returns an id, every other insert records its table and values. */
function recordInserts() {
  const inserts: { table: unknown; values: Record<string, unknown>; conflict?: Record<string, unknown> }[] = [];
  m.insert.mockImplementation((table: unknown) => ({
    values: (values: Record<string, unknown>) => {
      const entry: (typeof inserts)[number] = { table, values };
      inserts.push(entry);
      return Object.assign(Promise.resolve(undefined), {
        returning: vi.fn().mockResolvedValue([{ id: "pay" }]),
        onConflictDoUpdate: vi.fn((conflict: Record<string, unknown>) => {
          entry.conflict = conflict;
          return Promise.resolve(undefined);
        }),
      });
    },
  }));
  return inserts;
}

it("requires a resolved scope for a manual payment", async () => {
  await expect(applyAdminPaymentOperation("org", "admin", manualPayment)).rejects.toMatchObject({
    code: "VALIDATION",
  });
  expect(m.transaction).not.toHaveBeenCalled();
});

it("refuses an event manual payment for a member who does not participate in the event", async () => {
  m.select
    .mockReturnValueOnce(
      query([
        { id: "member", status: "approved" },
        { id: "payer", status: "active" },
      ]),
    )
    .mockReturnValueOnce(query([]));
  const inserts = recordInserts();

  await expect(applyAdminPaymentOperation("org", "admin", manualPayment, EVENT)).rejects.toMatchObject({
    code: "VALIDATION",
    message: "Member does not participate in this event",
  });

  expect(inserts).toEqual([]);
  const participation = m.select.mock.results[1]?.value;
  expect(participation.from).toHaveBeenCalledWith(eventParticipations);
  const params = new PgDialect().sqlToQuery(participation.where.mock.calls[0][0]).params;
  expect(params).toEqual(expect.arrayContaining(["org", "event-1", "member", "pending", "confirmed"]));
  expect(params).not.toContain("declined");
});

it("writes an event manual payment line with the event and activates from event_user_payment_status", async () => {
  m.select
    .mockReturnValueOnce(
      query([
        { id: "member", status: "approved" },
        { id: "payer", status: "active" },
      ]),
    )
    .mockReturnValueOnce(query([{ id: "participation" }]));
  const inserts = recordInserts();
  const set = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
  m.update.mockReturnValue({ set });
  const execute = vi.fn();
  m.transaction.mockImplementation((callback) =>
    callback({ select: m.select, insert: m.insert, update: m.update, execute }),
  );

  await expect(applyAdminPaymentOperation("org", "admin", manualPayment, EVENT)).resolves.toEqual({
    success: true,
    paymentId: "pay",
  });

  const line = inserts.find((row) => row.table === duesPayments);
  // No year on an event line: get_amount_paid sums by year and would count it toward annual dues.
  expect(line?.values).toMatchObject({ eventId: "event-1", year: null, userId: "member", paidByUserId: "payer" });
  // The gate runs in the payment's transaction, after the line it reads is written.
  expect(m.lifecycle).toHaveBeenCalledWith(expect.objectContaining({ execute }), "org", EVENT, {
    action: "recordManualPayment",
    memberId: "member",
    to: "active",
  });
  expect(set).not.toHaveBeenCalled();
});

it("keeps an annual manual payment line without an event and checks the camp year", async () => {
  m.campYear.mockResolvedValue(undefined);
  await expect(applyAdminPaymentOperation("org", "admin", manualPayment, { year: 2031 })).rejects.toMatchObject({
    code: "VALIDATION",
    message: "Camp year not found",
  });
  expect(m.transaction).not.toHaveBeenCalled();
});

it("assigns an event fee tier as an event assignment on the event unique index", async () => {
  m.tier.mockResolvedValue({ id: "tier", year: 2027, eventId: "event-1" });
  m.select.mockReturnValueOnce(query([{ id: "participation" }]));
  const inserts = recordInserts();

  await applyAdminPaymentOperation("org", "admin", {
    action: "assign_fee",
    memberId: "member",
    feeTierId: "tier",
    feeType: "base",
  });

  const assignment = inserts.find((row) => row.table === feeAssignments);
  expect(assignment?.values).toMatchObject({ eventId: "event-1", year: null, feeTierId: "tier", userId: "member" });
  expect(assignment?.conflict?.target).toEqual([
    feeAssignments.orgId,
    feeAssignments.eventId,
    feeAssignments.userId,
    feeAssignments.feeType,
  ]);
});

it("locks the org, then the admin's and member's profiles together in id order, before the tier or fee", async () => {
  m.tier.mockImplementation(async () => {
    locks.log.push("tier");
    return { id: "tier", year: 2027, eventId: null };
  });
  const inserts = recordInserts();
  await applyAdminPaymentOperation("org", "admin", {
    action: "assign_fee",
    memberId: "member",
    feeTierId: "tier",
    feeType: "addon",
  });
  expect(locks.log).toEqual(["org org", "profiles org admin,member", "tier"]);
  expect(inserts.find((row) => row.table === feeAssignments)).toBeDefined();
});

it("refuses a member outside the org before writing", async () => {
  m.tier.mockResolvedValue({ id: "tier", year: 2027, eventId: null });
  locks.member.mockImplementation(async (id: string) => (id === "admin" ? id : undefined));
  const inserts = recordInserts();
  await expect(
    applyAdminPaymentOperation("org", "admin", {
      action: "assign_fee",
      memberId: "member",
      feeTierId: "tier",
      feeType: "base",
    }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(inserts).toEqual([]);
});

it("refuses an event fee tier for a member who does not participate in its event", async () => {
  m.tier.mockResolvedValue({ id: "tier", year: 2027, eventId: "event-1" });
  m.select.mockReturnValueOnce(query([]));
  const inserts = recordInserts();
  await expect(
    applyAdminPaymentOperation("org", "admin", {
      action: "assign_fee",
      memberId: "member",
      feeTierId: "tier",
      feeType: "base",
    }),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  expect(inserts).toEqual([]);
});

it.each([
  { name: "another event", tier: { id: "tier", year: 2027, eventId: "event-2" }, scope: EVENT },
  { name: "an annual tier for an event", tier: { id: "tier", year: 2027, eventId: null }, scope: EVENT },
  { name: "an event tier for a year", tier: { id: "tier", year: 2027, eventId: "event-1" }, scope: { year: 2027 } },
  { name: "another year", tier: { id: "tier", year: 2026, eventId: null }, scope: { year: 2027 } },
])("refuses a fee tier from $name", async ({ tier, scope }) => {
  m.tier.mockResolvedValue(tier);
  const inserts = recordInserts();
  await expect(
    applyAdminPaymentOperation(
      "org",
      "admin",
      { action: "assign_fee", memberId: "member", feeTierId: "tier", feeType: "base" },
      scope,
    ),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  expect(inserts).toEqual([]);
});

it("nudges an event's visible participants from event_user_payment_status", async () => {
  m.org.mockResolvedValue({ id: "org", slug: "camp", customDomain: null });
  m.select.mockReturnValueOnce(
    query([{ userId: "member", name: "Ada Lovelace", email: "ada@example.com", amountOwed: "100", amountPaid: "40" }]),
  );
  m.sendEmail.mockResolvedValue({ success: true });

  await expect(
    applyAdminPaymentOperation("org", "admin", { action: "nudge", memberIds: ["member", "other"] }, EVENT),
  ).resolves.toEqual({ success: true, sent: 1, failed: 1 });

  const read = m.select.mock.results[0]?.value;
  expect(read.from).toHaveBeenCalledWith(eventUserPaymentStatus);
  const params = new PgDialect().sqlToQuery(read.where.mock.calls[0][0]).params;
  expect(params).toEqual(expect.arrayContaining(["org", "event-1", "member", "other", "confirmed"]));
  expect(m.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ memberId: "member", to: "ada@example.com" }));
});

it("links an event reminder to that event's checkout in both the email and the push", async () => {
  m.org.mockResolvedValue({
    id: "org",
    slug: "camp",
    customDomain: "camp.example",
    customDomainVerifiedAt: "2026-01-01",
  });
  m.select.mockReturnValueOnce(
    query([{ userId: "member", name: "Ada Lovelace", email: "ada@example.com", amountOwed: "100", amountPaid: "40" }]),
  );
  m.sendEmail.mockResolvedValue({ success: true });
  await applyAdminPaymentOperation("org", "admin", { action: "nudge", memberIds: ["member"] }, EVENT);
  const email = m.sendEmail.mock.calls[0]?.[0] as { react: { props: { paymentUrl: string } } };
  // Copilot 4491506328: the Wafflecamp custom-domain redirect drops ?eventId=, so an event reminder
  // goes to the canonical portal origin instead of the custom domain.
  expect(email.react.props.paymentUrl).toBe("https://camp.playaos.app/member/pay-dues?eventId=event-1");
  expect(push.sendPush).toHaveBeenCalledWith(
    expect.objectContaining({ data: { url: "/member/pay-dues?eventId=event-1" } }),
  );
});

// Copilot 4491506291: /member/pay-dues serves published events only.
it.each(["draft", "archived"])("rejects a reminder for a %s event before any email or push", async (status) => {
  m.event.mockResolvedValue({ status });
  m.org.mockResolvedValue({ id: "org", slug: "camp", customDomain: null });
  m.select.mockReturnValue(
    query([{ userId: "member", name: "Ada Lovelace", email: "ada@example.com", amountOwed: "100", amountPaid: "40" }]),
  );
  m.sendEmail.mockResolvedValue({ success: true });
  await expect(
    applyAdminPaymentOperation("org", "admin", { action: "nudge", memberIds: ["member"] }, EVENT),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  expect(m.sendEmail).not.toHaveBeenCalled();
  expect(push.sendPush).not.toHaveBeenCalled();
  expect(m.select).not.toHaveBeenCalled();
  expect(new PgDialect().sqlToQuery(m.event.mock.calls[0][0].where).params).toEqual(
    expect.arrayContaining(["org", "event-1"]),
  );
});

it("keeps the custom domain for an annual reminder", async () => {
  m.org.mockResolvedValue({
    id: "org",
    slug: "camp",
    customDomain: "camp.example",
    customDomainVerifiedAt: "2026-01-01",
  });
  m.campYear.mockResolvedValue({ year: 2027 });
  m.select.mockReturnValueOnce(
    query([{ userId: "member", name: "Ada Lovelace", email: "ada@example.com", amountOwed: "100", amountPaid: "40" }]),
  );
  m.sendEmail.mockResolvedValue({ success: true });
  await applyAdminPaymentOperation("org", "admin", { action: "nudge", memberIds: ["member"] }, { year: 2027 });
  const email = m.sendEmail.mock.calls[0]?.[0] as { react: { props: { paymentUrl: string } } };
  expect(email.react.props.paymentUrl).toBe("https://camp.example/member/payments");
  expect(m.event).not.toHaveBeenCalled();
});

it("nudges from the annual ledger for the active camp year", async () => {
  m.org.mockResolvedValue({ id: "org", slug: "camp", customDomain: null });
  m.campYear.mockResolvedValue({ year: 2027 });
  m.select.mockReturnValueOnce(query([]));
  await expect(
    applyAdminPaymentOperation("org", "admin", { action: "nudge", memberIds: ["member"] }, { year: 2027 }),
  ).resolves.toEqual({ success: true, sent: 0, failed: 1 });
  const selection = m.select.mock.calls[0]?.[0] as Record<string, unknown>;
  const owed = new PgDialect().sqlToQuery(selection.amountOwed as never);
  expect(owed.sql).toContain("get_amount_owed");
  expect(owed.params).toContain(2027);
  const read = m.select.mock.results[0]?.value;
  expect(read.from).toHaveBeenCalledWith(profiles);
  expect(new PgDialect().sqlToQuery(read.where.mock.calls[0][0]).params).toEqual(
    expect.arrayContaining(["org", "member"]),
  );
});

it("rejects an annual reminder for a year that is not the active camp year", async () => {
  m.org.mockResolvedValue({ id: "org", slug: "camp", customDomain: null });
  m.campYear.mockResolvedValue({ year: 2026 });
  await expect(
    applyAdminPaymentOperation("org", "admin", { action: "nudge", memberIds: ["member"] }, { year: 2027 }),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  expect(m.select).not.toHaveBeenCalled();
  expect(m.sendEmail).not.toHaveBeenCalled();
});

it("rejects an annual reminder when no camp year is active", async () => {
  m.campYear.mockResolvedValue(undefined);
  await expect(
    applyAdminPaymentOperation("org", "admin", { action: "nudge", memberIds: ["member"] }, { year: 2027 }),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  expect(m.select).not.toHaveBeenCalled();
});

it("skips members with nothing owed instead of sending a $0 reminder", async () => {
  m.org.mockResolvedValue({ id: "org", slug: "camp", customDomain: null });
  m.select.mockReturnValueOnce(
    query([
      { userId: "paid", name: "Paid Up", email: "paid@example.com", amountOwed: "100", amountPaid: "100" },
      { userId: "nofee", name: "No Fee", email: "nofee@example.com", amountOwed: "0", amountPaid: "0" },
    ]),
  );
  await expect(
    applyAdminPaymentOperation("org", "admin", { action: "nudge", memberIds: ["paid", "nofee"] }, EVENT),
  ).resolves.toEqual({ success: true, sent: 0, failed: 0 });
  expect(m.sendEmail).not.toHaveBeenCalled();
});
