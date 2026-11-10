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
}));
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
      select: () => query(locked ? [locked] : []),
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
  ["an unpublished event", () => m.event.mockResolvedValue({ status: "archived" }), "CONFLICT"],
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
  expect(order).toEqual(["provider:deactivate", "tx:start", "delete", "delete:code", "tx:commit", "provider:delete"]);
  expect(m.enqueue).not.toHaveBeenCalled();
});
it("keeps a redeemed discount code row, deactivated and unlinked, when discounts_applied references it", async () => {
  const order = lockedTx(assigned, [], { codeRedeemed: true });
  await expect(deleteProviderScholarship("org", "scholarship")).resolves.toEqual({ id: "scholarship", deleted: true });
  expect(order).toEqual(["tx:start", "delete", "delete:code", "update", "tx:commit"]);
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
