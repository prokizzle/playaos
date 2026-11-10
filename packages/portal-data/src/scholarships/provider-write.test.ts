import { discountCodeEvents, discountCodes, scholarships } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  profile: vi.fn(),
  select: vi.fn(),
  transaction: vi.fn(),
  secrets: vi.fn(),
  campaigns: vi.fn(),
  create: vi.fn(),
  get: vi.fn(),
  patch: vi.fn(),
  remove: vi.fn(),
  enqueue: vi.fn(),
  paid: vi.fn(),
  code: vi.fn(),
  update: vi.fn(),
  scholarship: vi.fn(),
  event: vi.fn(),
  participation: vi.fn(),
  org: vi.fn(),
  log: vi.fn(),
  lockWriter: vi.fn(),
  assertWritable: vi.fn(),
}));
vi.mock("./write-locks", () => ({ lockScholarshipWriter: m.lockWriter }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.assertWritable }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: m.profile },
      scholarships: { findFirst: m.scholarship },
      discountCodes: { findFirst: m.code },
      events: { findFirst: m.event },
      eventParticipations: { findFirst: m.participation },
      organizations: { findFirst: m.org },
    },
    select: m.select,
    transaction: m.transaction,
  },
}));
vi.mock("../givebutter/credentials", () => ({ getGivebutterSecrets: m.secrets }));
vi.mock("@playa-os/queue", () => ({ enqueue: m.enqueue }));
vi.mock("../givebutter/client", () => ({
  GivebutterClient: class {
    getCampaigns = m.campaigns;
    createDiscountCode = m.create;
    getDiscountCode = m.get;
    updateDiscountCode = m.patch;
    deleteDiscountCode = m.remove;
  },
  GivebutterApiError: class extends Error {
    statusCode = 422;
  },
}));
vi.mock("../payments/succeeded-payments", () => ({
  hasSucceededPayment: m.paid,
  NO_SUCCEEDED_PAYMENT_MESSAGE: "No payment",
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: m.log }));
const { createProviderScholarship, deleteProviderScholarship, updateProviderScholarshipStatus } = await import(
  "./provider-write"
);
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
const assigned = { id: "scholarship", status: "assigned", userId: "member", year: 2027, discountCodeId: "code" };
function query(rows: unknown[]) {
  const c = { from: vi.fn(), innerJoin: vi.fn(), where: vi.fn(), for: vi.fn(), limit: vi.fn().mockResolvedValue(rows) };
  for (const fn of [c.from, c.innerJoin, c.where, c.for]) fn.mockReturnValue(c);
  return c;
}
beforeEach(() => {
  vi.resetAllMocks();
  m.profile.mockResolvedValue({ id: "member" });
  m.select.mockReturnValue(query([{ campaignId: "42", itemId: "17" }]));
  m.secrets.mockResolvedValue({ apiKey: "mock" });
  m.campaigns.mockResolvedValue({ data: [{ id: "42", is_active: true }] });
  m.create.mockResolvedValue({ id: "99", active: true, used: 0 });
  m.get.mockResolvedValue({ active: false, used: 1 });
  m.patch.mockResolvedValue({ active: false, used: 1 });
  m.remove.mockResolvedValue(undefined);
  m.enqueue.mockResolvedValue({ msgId: 1 });
  m.paid.mockResolvedValue(true);
  m.code.mockResolvedValue({ id: "code", givebutterCampaignId: "42", givebutterDiscountCodeId: "99" });
  m.scholarship.mockResolvedValue(assigned);
  m.event.mockResolvedValue({ status: "published" });
  m.participation.mockResolvedValue({ profileId: "member" });
  m.org.mockResolvedValue({ preset: null, features: {} });
  m.lockWriter.mockResolvedValue(undefined);
  m.assertWritable.mockResolvedValue(undefined);
});
/**
 * A transaction whose locked re-read returns `locked`; records every write and when it ran.
 * `codeRedeemed` makes the guarded `discount_codes` delete match nothing, as when a
 * `discounts_applied` row still references the code.
 */
function lockedTx(locked: unknown, order: string[] = [], { codeRedeemed = false } = {}) {
  const where = (name: string, rows: unknown[]) => () => {
    order.push(name);
    return Object.assign(Promise.resolve(), { returning: async () => rows });
  };
  const update = () => ({ set: () => ({ where: where("update", [locked]) }) });
  const remove = (table: unknown) =>
    table === discountCodes
      ? { where: where("delete:code", codeRedeemed ? [] : [{ id: "code" }]) }
      : { where: where(table === scholarships ? "delete" : "delete:unknown", [locked]) };
  m.transaction.mockImplementation(async (callback) => {
    order.push("tx:start");
    const result = await callback({
      select: () => {
        const q = query(locked ? [locked] : []);
        q.for.mockImplementation(() => {
          order.push("lock:row");
          return q;
        });
        return q;
      },
      update,
      delete: remove,
    });
    order.push("tx:commit");
    return result;
  });
  return order;
}
it("targets the configured provider item for one use and durably queues failed rollback", async () => {
  m.transaction.mockRejectedValue(new Error("local insert failed"));
  m.remove.mockRejectedValue(new Error("provider offline"));
  await expect(
    createProviderScholarship("org", { year: 2030 }, { userId: "member", promoCode: " new ", discountAmount: 50 }),
  ).rejects.toThrow("local insert failed");
  expect(m.create).toHaveBeenCalledWith("42", {
    code: "NEW",
    type: "fixed",
    amount: 50,
    uses: 1,
    items: [17],
    all_items: false,
    active: true,
  });
  expect(m.enqueue).toHaveBeenCalledWith("givebutter_discount_cleanup", {
    type: "givebutter_discount_cleanup",
    orgId: "org",
    campaignId: "42",
    discountCodeId: "99",
    retryCount: 0,
  });
});
it("still rethrows the original error when queueing the provider cleanup also fails", async () => {
  m.transaction.mockRejectedValue(new Error("local insert failed"));
  m.remove.mockRejectedValue(new Error("provider offline"));
  m.enqueue.mockRejectedValue(new Error("queue down"));
  await expect(
    createProviderScholarship("org", { year: 2030 }, { userId: "member", promoCode: "CODE", discountAmount: 50 }),
  ).rejects.toThrow("local insert failed");
  expect(m.log).toHaveBeenCalledWith(
    expect.objectContaining({ message: "queue down" }),
    expect.objectContaining({ action: "scholarships.providerCreate.cleanup.enqueue" }),
  );
});
it("maps the Base Dues tier for the caller's resolved year, never an active-year default", async () => {
  const lookup = query([{ campaignId: "42", itemId: null }]);
  m.select.mockReturnValue(lookup);
  await expect(
    createProviderScholarship("org", { year: 2030 }, { userId: "member", promoCode: "CODE", discountAmount: 50 }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const where = new PgDialect().sqlToQuery(lookup.where.mock.calls[0][0]);
  expect(where.sql).toContain('"fee_tiers"."year"');
  // An event's Base Dues tier that keeps its year must never back an annual scholarship.
  expect(where.sql).toContain('"fee_tiers"."event_id" is null');
  expect(where.params).toEqual(expect.arrayContaining(["org", 2030, "base_dues"]));
});
it("maps an event scholarship to the event's Base Dues tier and writes event_id, not year", async () => {
  const lookup = query([{ campaignId: "42", itemId: "17" }]);
  m.select.mockReturnValue(lookup);
  const inserts: { table: unknown; row: Record<string, unknown> }[] = [];
  m.transaction.mockImplementation(async (callback) =>
    callback({
      insert: (table: unknown) => ({
        values: (row: Record<string, unknown>) => {
          inserts.push({ table, row });
          const returning = async () =>
            table === discountCodes ? [{ id: "new-code" }] : [{ id: "new-scholarship", ...row }];
          return Object.assign(Promise.resolve(), { returning });
        },
      }),
    }),
  );
  await expect(
    createProviderScholarship(
      "org",
      { year: 2030, eventId: "event-1" },
      { userId: "member", promoCode: "CODE", discountAmount: 50 },
    ),
  ).resolves.toMatchObject({ eventId: "event-1", year: null });
  const where = new PgDialect().sqlToQuery(lookup.where.mock.calls[0][0]);
  expect(where.sql).toContain('"fee_tiers"."event_id"');
  expect(where.sql).not.toContain('"fee_tiers"."year"');
  expect(where.params).toEqual(expect.arrayContaining(["org", "event-1", "base_dues"]));
  expect(inserts.map((entry) => entry.table)).toEqual([discountCodes, discountCodeEvents, scholarships]);
  expect(inserts[0].row).toMatchObject({ year: null });
  expect(inserts[1].row).toEqual({ orgId: "org", discountCodeId: "new-code", eventId: "event-1" });
  expect(inserts[2].row).toMatchObject({ eventId: "event-1", year: null, userId: "member" });
});
it.each([
  ["an unpublished event", () => m.event.mockResolvedValue({ status: "draft" }), "CONFLICT"],
  ["a member outside the event", () => m.participation.mockResolvedValue(undefined), "CONFLICT"],
  ["an event missing from the org", () => m.event.mockResolvedValue(undefined), "NOT_FOUND"],
  [
    "an event with dues disabled",
    () => m.event.mockResolvedValue({ status: "published", featureOverrides: { DuesPayments: false } }),
    "FORBIDDEN",
  ],
])("refuses an event scholarship for %s before contacting the provider", async (_name, arrange, code) => {
  arrange();
  await expect(
    createProviderScholarship(
      "org",
      { year: 2030, eventId: "event-1" },
      { userId: "member", promoCode: "CODE", discountAmount: 50 },
    ),
  ).rejects.toMatchObject({ code });
  expect(m.create).not.toHaveBeenCalled();
  expect(m.transaction).not.toHaveBeenCalled();
});
it("rejects missing selected item without making a provider request", async () => {
  m.select.mockReturnValue(query([{ campaignId: "42", itemId: null }]));
  await expect(
    createProviderScholarship("org", { year: 2030 }, { userId: "member", promoCode: "CODE", discountAmount: 50 }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(m.create).not.toHaveBeenCalled();
});
it("rejects a foreign member before contacting provider", async () => {
  m.profile.mockResolvedValue(null);
  await expect(
    createProviderScholarship("org", { year: 2030 }, { userId: "foreign", promoCode: "CODE", discountAmount: 50 }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(m.create).not.toHaveBeenCalled();
});
it("verifies redeemed provider state before marking used", async () => {
  m.get.mockResolvedValue({ active: true, used: 0 });
  lockedTx(assigned);
  await expect(updateProviderScholarshipStatus("org", "scholarship", "used")).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect(m.transaction).not.toHaveBeenCalled();
  expect(m.remove).not.toHaveBeenCalled();
});
it("restores provider active state if local status update fails", async () => {
  m.get.mockResolvedValue({ active: true, used: 0 });
  m.transaction.mockImplementation((callback) =>
    callback({
      select: () => query([assigned]),
      update: () => ({ set: () => ({ where: vi.fn().mockRejectedValue(new Error("db failed")) }) }),
    }),
  );
  await expect(updateProviderScholarshipStatus("org", "scholarship", "expired")).rejects.toThrow("db failed");
  expect(m.patch.mock.calls).toEqual([
    ["42", "99", false],
    ["42", "99", true],
  ]);
  expect(m.remove).not.toHaveBeenCalled();
});
it("calls Givebutter before taking the row lock", async () => {
  const order = lockedTx(assigned);
  m.patch.mockImplementation(async () => {
    order.push("provider:patch");
    return { active: false, used: 0 };
  });
  await updateProviderScholarshipStatus("org", "scholarship", "expired");
  expect(order.indexOf("provider:patch")).toBeLessThan(order.indexOf("tx:start"));
});
it("matches the provider to the concurrently committed status instead of the stale read", async () => {
  m.get.mockResolvedValue({ active: true, used: 0 });
  // Another request expired it between our unlocked read and our lock.
  lockedTx({ ...assigned, status: "expired" });
  await expect(updateProviderScholarshipStatus("org", "scholarship", "expired")).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect(m.patch.mock.calls).toEqual([
    ["42", "99", false],
    ["42", "99", false],
  ]);
});
it("deletes in order: deactivate at Givebutter, delete the local rows, then delete the provider code", async () => {
  const order = lockedTx(assigned);
  m.patch.mockImplementation(async () => {
    order.push("provider:deactivate");
    return { active: false, used: 0 };
  });
  m.remove.mockImplementation(async () => {
    order.push("provider:delete");
  });
  await expect(deleteProviderScholarship("org", "scholarship")).resolves.toEqual({ id: "scholarship", deleted: true });
  expect(m.patch).toHaveBeenCalledWith("42", "99", false);
  expect(order).toEqual([
    "provider:deactivate",
    "tx:start",
    "lock:row",
    "delete",
    "delete:code",
    "tx:commit",
    "provider:delete",
  ]);
  expect(m.enqueue).not.toHaveBeenCalled();
});
it("keeps a redeemed discount code row, deactivated and unlinked, when discounts_applied references it", async () => {
  const order = lockedTx(assigned, [], { codeRedeemed: true });
  await expect(deleteProviderScholarship("org", "scholarship")).resolves.toEqual({ id: "scholarship", deleted: true });
  expect(order).toEqual(["tx:start", "lock:row", "delete", "delete:code", "update", "tx:commit"]);
  expect(m.remove).toHaveBeenCalledWith("42", "99");
});
it("lets a deleted scholarship's promo code be issued again", async () => {
  // `discount_codes.code` is globally unique: model that constraint across the delete and the re-create.
  const codes = new Map<string, string>([["code", "REUSE"]]);
  m.code.mockResolvedValue({ id: "code", code: "REUSE", givebutterCampaignId: "42", givebutterDiscountCodeId: "99" });
  m.transaction.mockImplementation(async (callback) =>
    callback({
      select: () => query([assigned]),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
      delete: (table: unknown) => ({
        where: () =>
          Object.assign(Promise.resolve(), {
            returning: async () => (table === discountCodes && codes.delete("code") ? [{ id: "code" }] : []),
          }),
      }),
      insert: (table: unknown) => ({
        values: (row: { code?: string }) => ({
          returning: async () => {
            if (table !== discountCodes) return [{ id: "new-scholarship", promoCode: "REUSE" }];
            if ([...codes.values()].includes(row.code ?? ""))
              throw Object.assign(new Error("duplicate key value"), { code: "23505" });
            codes.set("new-code", row.code ?? "");
            return [{ id: "new-code" }];
          },
        }),
      }),
    }),
  );
  await deleteProviderScholarship("org", "scholarship");
  m.create.mockResolvedValue({ id: "100", active: true, used: 0 });
  await expect(
    createProviderScholarship("org", { year: 2030 }, { userId: "member", promoCode: "reuse", discountAmount: 50 }),
  ).resolves.toMatchObject({ id: "new-scholarship", promoCode: "REUSE" });
  expect([...codes.values()]).toEqual(["REUSE"]);
  expect(m.enqueue).not.toHaveBeenCalled();
});
it("queues provider cleanup when the post-commit Givebutter delete fails", async () => {
  lockedTx(assigned);
  m.remove.mockRejectedValue(new Error("provider offline"));
  await expect(deleteProviderScholarship("org", "scholarship")).resolves.toEqual({ id: "scholarship", deleted: true });
  expect(m.enqueue).toHaveBeenCalledWith("givebutter_discount_cleanup", {
    type: "givebutter_discount_cleanup",
    orgId: "org",
    campaignId: "42",
    discountCodeId: "99",
    retryCount: 0,
  });
});
it("queues an event code's cleanup with its eventId when the create rollback cannot delete it (playa-0i3qp.11.4.12)", async () => {
  m.transaction.mockRejectedValue(new Error("local insert failed"));
  m.remove.mockRejectedValue(new Error("provider offline"));
  await expect(
    createProviderScholarship(
      "org",
      { year: 2030, eventId: "event-1" },
      { userId: "member", promoCode: "CODE", discountAmount: 50 },
    ),
  ).rejects.toThrow("local insert failed");
  expect(m.enqueue).toHaveBeenCalledWith("givebutter_discount_cleanup", {
    type: "givebutter_discount_cleanup",
    orgId: "org",
    campaignId: "42",
    discountCodeId: "99",
    eventId: "event-1",
    retryCount: 0,
  });
});
it("queues an event scholarship's post-delete cleanup with its eventId", async () => {
  const eventScholarship = { ...assigned, year: null, eventId: "event-1" };
  m.scholarship.mockResolvedValue(eventScholarship);
  lockedTx(eventScholarship);
  m.remove.mockRejectedValue(new Error("provider offline"));
  await expect(deleteProviderScholarship("org", "scholarship")).resolves.toEqual({ id: "scholarship", deleted: true });
  expect(m.enqueue).toHaveBeenCalledWith(
    "givebutter_discount_cleanup",
    expect.objectContaining({ eventId: "event-1", campaignId: "42", discountCodeId: "99" }),
  );
});
it("reactivates the provider code and keeps it when the local delete fails", async () => {
  m.transaction.mockRejectedValue(new Error("db failed"));
  await expect(deleteProviderScholarship("org", "scholarship")).rejects.toThrow("db failed");
  expect(m.patch.mock.calls).toEqual([
    ["42", "99", false],
    ["42", "99", true],
  ]);
  expect(m.remove).not.toHaveBeenCalled();
  expect(m.enqueue).not.toHaveBeenCalled();
});

// Archived events are read-only (ADR-132, playa-0i3qp.11.2.58).
const archivedRow = { ...assigned, year: null, eventId: "event-1" };
const EVENT_DATA = { userId: "member", promoCode: "camp", discountAmount: 50 };

it("refuses creating for an archived event before any Givebutter call", async () => {
  m.event.mockResolvedValue({ status: "archived" });
  await expect(createProviderScholarship("org", { year: 2030, eventId: "event-1" }, EVENT_DATA)).rejects.toBeInstanceOf(
    EventReadOnlyError,
  );
  expect(m.create).not.toHaveBeenCalled();
  expect(m.transaction).not.toHaveBeenCalled();
});

it("locks org and member, checks the event in the insert transaction, and cleans up the provider code on refusal", async () => {
  m.assertWritable.mockRejectedValue(new EventReadOnlyError("event-1"));
  m.transaction.mockImplementation((callback) => callback({}));
  await expect(createProviderScholarship("org", { year: 2030, eventId: "event-1" }, EVENT_DATA)).rejects.toBeInstanceOf(
    EventReadOnlyError,
  );
  expect(m.lockWriter).toHaveBeenCalledWith(expect.anything(), "org", "member");
  expect(m.assertWritable).toHaveBeenCalledWith(expect.anything(), "org", "event-1");
  expect(m.lockWriter.mock.invocationCallOrder[0]).toBeLessThan(m.assertWritable.mock.invocationCallOrder[0] ?? 0);
  expect(m.remove).toHaveBeenCalledWith("42", "99");
});

it.each(["expired", "assigned"] as const)(
  "refuses %s on an archived event before changing Givebutter",
  async (status) => {
    m.scholarship.mockResolvedValue({ ...archivedRow, status: status === "assigned" ? "expired" : "assigned" });
    m.assertWritable.mockRejectedValue(new EventReadOnlyError("event-1"));
    await expect(updateProviderScholarshipStatus("org", "scholarship", status)).rejects.toBeInstanceOf(
      EventReadOnlyError,
    );
    expect(m.assertWritable).toHaveBeenCalledWith(expect.anything(), "org", "event-1");
    expect(m.patch).not.toHaveBeenCalled();
    expect(m.transaction).not.toHaveBeenCalled();
  },
);

it("restores Givebutter when the event is archived between the pre-check and the row lock", async () => {
  m.scholarship.mockResolvedValue(archivedRow);
  m.get.mockResolvedValue({ active: true, used: 0 });
  m.assertWritable.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new EventReadOnlyError("event-1"));
  lockedTx(archivedRow);
  await expect(updateProviderScholarshipStatus("org", "scholarship", "expired")).rejects.toBeInstanceOf(
    EventReadOnlyError,
  );
  expect(m.patch.mock.calls).toEqual([
    ["42", "99", false],
    ["42", "99", true],
  ]);
});

it("still marks an archived event's scholarship used: the payment already succeeded", async () => {
  m.scholarship.mockResolvedValue(archivedRow);
  m.assertWritable.mockRejectedValue(new EventReadOnlyError("event-1"));
  const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);
  m.transaction.mockImplementation((callback) =>
    callback({
      select: () => query([archivedRow]),
      update: () => ({
        set: () => ({ where: () => Object.assign(Promise.resolve(), { returning: async () => [archivedRow] }) }),
      }),
      insert: () => ({ values: () => ({ onConflictDoNothing }) }),
    }),
  );
  await expect(updateProviderScholarshipStatus("org", "scholarship", "used")).resolves.toEqual(archivedRow);
  expect(m.assertWritable).not.toHaveBeenCalled();
  expect(onConflictDoNothing).toHaveBeenCalled();
});

it("refuses deleting an archived event's scholarship before deactivating at Givebutter", async () => {
  m.scholarship.mockResolvedValue(archivedRow);
  m.assertWritable.mockRejectedValue(new EventReadOnlyError("event-1"));
  await expect(deleteProviderScholarship("org", "scholarship")).rejects.toBeInstanceOf(EventReadOnlyError);
  expect(m.patch).not.toHaveBeenCalled();
  expect(m.transaction).not.toHaveBeenCalled();
});

it("re-checks the event under the row lock on delete and restores Givebutter on refusal", async () => {
  m.scholarship.mockResolvedValue(archivedRow);
  m.assertWritable.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new EventReadOnlyError("event-1"));
  const order = lockedTx(archivedRow);
  await expect(deleteProviderScholarship("org", "scholarship")).rejects.toBeInstanceOf(EventReadOnlyError);
  expect(order).not.toContain("delete");
  expect(m.patch.mock.calls).toEqual([
    ["42", "99", false],
    ["42", "99", true],
  ]);
});

// Another expiry commits, then the event is archived, while this request awaits Givebutter: the
// archive refusal must restore the provider to the row as it is now, not the stale read (#2397).
it.each([
  ["expire", () => updateProviderScholarshipStatus("org", "scholarship", "expired")],
  ["delete", () => deleteProviderScholarship("org", "scholarship")],
] as const)(
  "restores Givebutter to the current row when an archive refuses a %s after another expiry",
  async (_name, run) => {
    // Arrange: the unlocked read sees assigned; the re-read after the refusal sees the committed expiry.
    m.scholarship.mockResolvedValueOnce(archivedRow).mockResolvedValueOnce({ ...archivedRow, status: "expired" });
    m.get.mockResolvedValue({ active: true, used: 0 });
    m.assertWritable.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new EventReadOnlyError("event-1"));
    lockedTx(archivedRow);

    // Act
    await expect(run()).rejects.toBeInstanceOf(EventReadOnlyError);

    // Assert: deactivated for the write, then left inactive to match the expired row.
    expect(m.patch.mock.calls).toEqual([
      ["42", "99", false],
      ["42", "99", false],
    ]);
  },
);

// An assigned scholarship's code can be inactive at Givebutter. When an archive refuses an expiry
// and nothing else changed the row, the rollback restores that prior state, not "assigned = active".
it("restores an unchanged assigned scholarship's inactive Givebutter code as inactive after an archive refusal", async () => {
  // Arrange: the row is unchanged on the re-read; the provider code was already inactive.
  m.scholarship.mockResolvedValue(archivedRow);
  m.get.mockResolvedValue({ active: false, used: 0 });
  m.assertWritable.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new EventReadOnlyError("event-1"));
  lockedTx(archivedRow);

  // Act
  await expect(updateProviderScholarshipStatus("org", "scholarship", "expired")).rejects.toBeInstanceOf(
    EventReadOnlyError,
  );

  // Assert: deactivated for the write, then restored to its prior inactive state.
  expect(m.patch.mock.calls).toEqual([
    ["42", "99", false],
    ["42", "99", false],
  ]);
});

it("leaves Givebutter alone when the scholarship was deleted before an archive refused the write", async () => {
  m.scholarship.mockResolvedValueOnce(archivedRow).mockResolvedValueOnce(undefined);
  m.get.mockResolvedValue({ active: true, used: 0 });
  m.assertWritable.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new EventReadOnlyError("event-1"));
  lockedTx(archivedRow);

  await expect(updateProviderScholarshipStatus("org", "scholarship", "expired")).rejects.toBeInstanceOf(
    EventReadOnlyError,
  );

  expect(m.patch.mock.calls).toEqual([["42", "99", false]]);
});

// A refund holds the event FOR UPDATE (the bike window trigger), then resets the scholarship; a
// writer that locked the scholarship row first and then waited for the event deadlocked with it.
it.each([
  ["expired", () => updateProviderScholarshipStatus("org", "scholarship", "expired")],
  ["delete", () => deleteProviderScholarship("org", "scholarship")],
] as const)("holds the event before the scholarship row lock in the transaction (%s)", async (_name, run) => {
  m.scholarship.mockResolvedValue(archivedRow);
  m.get.mockResolvedValue({ active: true, used: 0 });
  const order = lockedTx(archivedRow);
  m.assertWritable.mockImplementation(async () => {
    order.push("event");
  });
  await run();
  const inTx = order.slice(order.indexOf("tx:start"));
  expect(inTx.indexOf("event")).toBeGreaterThan(-1);
  expect(inTx.indexOf("event")).toBeLessThan(inTx.indexOf("lock:row"));
});

it.each([
  ["expired", () => updateProviderScholarshipStatus("org", "scholarship", "expired")],
  ["delete", () => deleteProviderScholarship("org", "scholarship")],
] as const)("refuses a row whose event moved after the pre-read (%s)", async (_name, run) => {
  m.scholarship.mockResolvedValue(archivedRow);
  m.get.mockResolvedValue({ active: true, used: 0 });
  const order = lockedTx({ ...archivedRow, eventId: "event-2" });
  await expect(run()).rejects.toThrow("Scholarship changed");
  expect(order).not.toContain("delete");
  expect(order).not.toContain("update");
});
