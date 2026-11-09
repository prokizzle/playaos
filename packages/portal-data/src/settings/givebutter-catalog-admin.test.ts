import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  secrets: vi.fn(),
  campaigns: vi.fn(),
  items: vi.fn(),
  where: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  upsert: vi.fn(),
  mapped: vi.fn(),
  execute: vi.fn(),
  orgLock: vi.fn(),
  writable: vi.fn(),
}));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.orgLock }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable }));
vi.mock("@playa-os/db/client", () => {
  const db = {
    select: () => ({ from: () => ({ where: m.where, innerJoin: () => ({ where: m.mapped }) }) }),
    insert: m.insert,
    execute: m.execute,
  };
  return { dbAdmin: { ...db, transaction: (fn: (tx: typeof db) => unknown) => fn(db) } };
});
vi.mock("../givebutter/credentials", () => ({ getGivebutterSecrets: m.secrets }));
vi.mock("../givebutter/client", () => ({
  GivebutterClient: class {
    getCatalogCampaigns = m.campaigns;
    getCampaignTicketItems = m.items;
  },
}));
const { updateAdminGivebutterCatalog } = await import("./givebutter-catalog-admin");
beforeEach(() => {
  vi.resetAllMocks();
  m.secrets.mockResolvedValue({ apiKey: "key" });
  m.campaigns.mockResolvedValue([{ id: 1, title: "Dues", status: "active" }]);
  m.items.mockResolvedValue([{ id: 2, campaign_id: 1, name: "Base", price: 995, active: true }]);
  m.where.mockResolvedValue([{ id: "fee", eventId: null }]);
  m.mapped.mockResolvedValue([]);
  m.insert.mockReturnValue({ values: m.values });
  m.values.mockReturnValue({ onConflictDoUpdate: m.upsert });
});
it("locks the org, then the campaign, then checks the tier's event before mapping (playa-0i3qp.11.2.42)", async () => {
  m.where.mockResolvedValue([{ id: "fee", eventId: "event-1" }]);
  await updateAdminGivebutterCatalog(
    "org",
    { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 },
    { year: 2030, eventId: "event-1" },
  );
  expect(m.writable).toHaveBeenCalledWith(expect.anything(), "org", "event-1");
  const [org] = m.orgLock.mock.invocationCallOrder;
  const [lock] = m.execute.mock.invocationCallOrder;
  const [event] = m.writable.mock.invocationCallOrder;
  const [insert] = m.insert.mock.invocationCallOrder;
  expect(org).toBeLessThan(lock ?? 0);
  expect(lock).toBeLessThan(event ?? 0);
  expect(event).toBeLessThan(insert ?? 0);
});
it("refuses an archived event's tier mapping without inserting", async () => {
  const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
  m.where.mockResolvedValue([{ id: "fee", eventId: "event-1" }]);
  m.writable.mockRejectedValue(new EventReadOnlyError("event-1"));
  await expect(
    updateAdminGivebutterCatalog(
      "org",
      { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 },
      { year: 2030, eventId: "event-1" },
    ),
  ).rejects.toBeInstanceOf(EventReadOnlyError);
  expect(m.insert).not.toHaveBeenCalled();
});
it("preserves old cache if one provider page fails", async () => {
  m.items.mockRejectedValue(new Error("provider unavailable"));
  await expect(updateAdminGivebutterCatalog("org", { action: "sync" })).rejects.toThrow("provider unavailable");
  expect(m.insert).not.toHaveBeenCalled();
});
it("atomically replaces both cached collections only after all reads succeed", async () => {
  await expect(updateAdminGivebutterCatalog("org", { action: "sync" })).resolves.toEqual({ campaigns: 1, items: 1 });
  const saved = m.values.mock.calls[0][0];
  expect(saved.orgId).toBe("org");
  expect(JSON.parse(saved.value)).toMatchObject({
    campaigns: [{ id: 1, status: "active" }],
    items: [{ id: 2, campaignId: 1, active: true }],
  });
});
it("refuses inactive campaign or wrong campaign item", async () => {
  m.campaigns.mockResolvedValue([{ id: 1, status: "archived" }]);
  await expect(
    updateAdminGivebutterCatalog("org", { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(m.insert).not.toHaveBeenCalled();
  m.campaigns.mockResolvedValue([{ id: 1, status: "active" }]);
  m.items.mockResolvedValue([{ id: 2, campaign_id: 99, active: true }]);
  await expect(
    updateAdminGivebutterCatalog("org", { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 }),
  ).rejects.toMatchObject({ code: "conflict" });
});
const setTier = { action: "set_active_tier" as const, tier: "base_dues" as const, campaignId: 1, itemId: 2 };
const params = () => new PgDialect().sqlToQuery(m.where.mock.calls[0][0]).params;
it("writes exact selected item onto a year's annual base-dues fee mapping", async () => {
  await updateAdminGivebutterCatalog("org", setTier, { year: 2030 });
  expect(m.values).toHaveBeenCalledWith({ orgId: "org", feeTierId: "fee", campaignId: "1", itemId: "2" });
  expect(params()).toEqual(expect.arrayContaining(["org", 2030, "base_dues", true]));
  expect(new PgDialect().sqlToQuery(m.where.mock.calls[0][0]).sql).toContain('"event_id" is null');
});
it("maps the item onto the event's own base-dues tier", async () => {
  await updateAdminGivebutterCatalog("org", setTier, { year: 2030, eventId: "event-1" });
  expect(params()).toEqual(expect.arrayContaining(["org", "event-1", "base_dues", true]));
  expect(params()).not.toContain(2030);
});
it("does not invent a base-dues tier", async () => {
  m.where.mockResolvedValue([]);
  await expect(updateAdminGivebutterCatalog("org", setTier, { year: 2030, eventId: "event-1" })).rejects.toMatchObject({
    code: "conflict",
    message: "Configure exactly one active Base Dues fee tier for this event",
  });
  expect(m.insert).not.toHaveBeenCalled();
});
it("does not select a tier without a resolved scope", async () => {
  await expect(updateAdminGivebutterCatalog("org", setTier)).rejects.toMatchObject({
    code: "VALIDATION",
    message: expect.stringContaining("needs a resolved event or year"),
  });
  expect(m.insert).not.toHaveBeenCalled();
});

// Copilot 4491506224: payments are attributed by campaign alone, so one campaign may fund one ledger.
it.each([
  {
    name: "two events",
    tier: { id: "fee", eventId: "event-1" },
    other: "event-2",
    scope: { year: 2030, eventId: "event-1" },
  },
  {
    name: "an event and annual dues",
    tier: { id: "fee", eventId: "event-1" },
    other: null,
    scope: { year: 2030, eventId: "event-1" },
  },
  { name: "annual dues and an event", tier: { id: "fee", eventId: null }, other: "event-1", scope: { year: 2030 } },
])("refuses to share one campaign between $name", async ({ tier, other, scope }) => {
  m.where.mockResolvedValue([tier]);
  m.mapped.mockResolvedValue([{ eventId: other }]);
  await expect(updateAdminGivebutterCatalog("org", setTier, scope)).rejects.toMatchObject({ code: "conflict" });
  expect(m.insert).not.toHaveBeenCalled();
  expect(m.execute).toHaveBeenCalledTimes(1);
});
it("allows remapping within one event and annual tiers of different years on one campaign", async () => {
  m.where.mockResolvedValue([{ id: "fee", eventId: "event-1" }]);
  m.mapped.mockResolvedValue([{ eventId: "event-1" }]);
  await updateAdminGivebutterCatalog("org", setTier, { year: 2030, eventId: "event-1" });
  m.where.mockResolvedValue([{ id: "fee-2031", eventId: null }]);
  m.mapped.mockResolvedValue([{ eventId: null }]);
  await updateAdminGivebutterCatalog("org", setTier, { year: 2031 });
  expect(m.upsert).toHaveBeenCalledTimes(2);
});
