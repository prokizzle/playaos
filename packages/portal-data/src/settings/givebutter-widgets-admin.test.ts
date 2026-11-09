import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  orderBy: vi.fn(),
  selectWhere: vi.fn(),
  values: vi.fn(),
  upsert: vi.fn(),
  deleteWhere: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  returning: vi.fn(),
  lockFor: vi.fn(),
  orgLock: vi.fn(),
  writable: vi.fn(),
}));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.orgLock }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable }));
/** Record a builder call, then hand back the next link of the chain. */
function tap<T>(spy: (...args: unknown[]) => unknown, next: T) {
  return (...args: unknown[]) => {
    spy(...args);
    return next;
  };
}
vi.mock("@playa-os/db/client", () => {
  const db = {
    select: () => ({
      from: () => ({ where: tap(m.selectWhere, { orderBy: m.orderBy, limit: () => ({ for: m.lockFor }) }) }),
    }),
    insert: () => ({ values: tap(m.values, { onConflictDoUpdate: m.upsert }) }),
    delete: () => ({ where: tap(m.deleteWhere, { returning: m.returning }) }),
    update: () => ({ set: tap(m.updateSet, { where: tap(m.updateWhere, { returning: m.returning }) }) }),
  };
  return { dbAdmin: { ...db, transaction: (fn: (tx: typeof db) => unknown) => fn(db) } };
});
vi.mock("drizzle-orm", () => ({
  and: (...c: unknown[]) => ({ and: c }),
  asc: (c: unknown) => ({ asc: c }),
  eq: (col: unknown, val: unknown) => ({ eq: [col, val] }),
  isNull: (col: unknown) => ({ isNull: col }),
  isNotNull: (col: unknown) => ({ isNotNull: col }),
}));
vi.mock("@playa-os/db/schema", () => ({
  givebutterWidgets: new Proxy({}, { get: (_t, key) => `givebutterWidgets.${String(key)}` }),
}));

const { getAdminWidgets, updateAdminWidget, widgetOperationSchema } = await import("./givebutter-widgets-admin");

beforeEach(() => {
  vi.resetAllMocks();
  m.orderBy.mockResolvedValue([{ id: "w1", category: "dues", tierKey: "base" }]);
  m.upsert.mockResolvedValue(undefined);
  m.returning.mockResolvedValue([{ id: "w1" }]);
  m.lockFor.mockResolvedValue([{ eventId: "event-1" }]);
});

describe("widgetOperationSchema", () => {
  it("accepts a known tier key for the category and rejects one from another category", () => {
    const upsert = { action: "upsert", category: "dues", tierKey: "base", widgetId: "abc123", label: null };
    expect(widgetOperationSchema.safeParse(upsert).success).toBe(true);
    expect(widgetOperationSchema.safeParse({ ...upsert, tierKey: "30" }).success).toBe(false);
    expect(widgetOperationSchema.safeParse({ ...upsert, category: "rv_addon", tierKey: "30" }).success).toBe(true);
  });

  it("rejects widget ids that are not alphanumeric and unknown keys", () => {
    const upsert = { action: "upsert", category: "donation", tierKey: "default", widgetId: "abc", label: "x" };
    expect(widgetOperationSchema.safeParse({ ...upsert, widgetId: "a/b" }).success).toBe(false);
    expect(widgetOperationSchema.safeParse({ ...upsert, extra: true }).success).toBe(false);
    expect(widgetOperationSchema.safeParse({ action: "delete", id: "not-a-uuid" }).success).toBe(false);
  });
});

describe("getAdminWidgets", () => {
  it("lists a year's annual widgets for this camp only", async () => {
    await expect(getAdminWidgets("org-1", { year: 2030 })).resolves.toEqual({
      year: 2030,
      eventId: null,
      widgets: [{ id: "w1", category: "dues", tierKey: "base" }],
    });
    expect(m.selectWhere).toHaveBeenCalledWith({
      and: [
        { eq: ["givebutterWidgets.orgId", "org-1"] },
        { and: [{ eq: ["givebutterWidgets.year", 2030] }, { isNull: "givebutterWidgets.eventId" }] },
      ],
    });
  });

  it("lists an event's own widgets, whatever their year", async () => {
    await expect(getAdminWidgets("org-1", { year: 2030, eventId: "event-1" })).resolves.toMatchObject({
      year: 2030,
      eventId: "event-1",
    });
    expect(m.selectWhere).toHaveBeenCalledWith({
      and: [{ eq: ["givebutterWidgets.orgId", "org-1"] }, { eq: ["givebutterWidgets.eventId", "event-1"] }],
    });
  });
});

describe("updateAdminWidget", () => {
  const upsert = { action: "upsert" as const, category: "dues" as const, tierKey: "base", widgetId: "w9", label: "B" };

  it("upserts an annual widget into the year, reactivating an existing widget for the same key", async () => {
    await expect(updateAdminWidget("org-1", upsert, { year: 2030 })).resolves.toEqual({ success: true });
    expect(m.values).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", eventId: null, year: 2030, category: "dues", isActive: true }),
    );
    expect(m.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        target: [
          "givebutterWidgets.orgId",
          "givebutterWidgets.category",
          "givebutterWidgets.tierKey",
          "givebutterWidgets.year",
        ],
        targetWhere: { isNull: "givebutterWidgets.eventId" },
        set: expect.objectContaining({ widgetId: "w9", label: "B", isActive: true }),
      }),
    );
  });

  it("upserts an event widget with the event and no year, on the event unique index", async () => {
    await updateAdminWidget("org-1", upsert, { year: 2030, eventId: "event-1" });
    expect(m.values).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", eventId: "event-1", year: null }));
    expect(m.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        target: [
          "givebutterWidgets.orgId",
          "givebutterWidgets.eventId",
          "givebutterWidgets.category",
          "givebutterWidgets.tierKey",
        ],
        targetWhere: { isNotNull: "givebutterWidgets.eventId" },
      }),
    );
  });

  it("does not upsert without a resolved scope", async () => {
    await expect(updateAdminWidget("org-1", upsert)).rejects.toMatchObject({
      code: "VALIDATION",
      message: expect.stringContaining("needs a resolved event or year"),
    });
    expect(m.values).not.toHaveBeenCalled();
  });

  it("scopes delete and toggle to the camp and reports a missing widget as not found", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    await updateAdminWidget("org-1", { action: "delete", id });
    expect(m.deleteWhere).toHaveBeenCalledWith({
      and: [{ eq: ["givebutterWidgets.orgId", "org-1"] }, { eq: ["givebutterWidgets.id", id] }],
    });

    await updateAdminWidget("org-1", { action: "toggle", id, isActive: false });
    expect(m.updateSet).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
    expect(m.updateWhere).toHaveBeenCalledWith({
      and: [{ eq: ["givebutterWidgets.orgId", "org-1"] }, { eq: ["givebutterWidgets.id", id] }],
    });

    m.lockFor.mockResolvedValue([]);
    m.updateSet.mockClear();
    await expect(updateAdminWidget("org-2", { action: "toggle", id, isActive: true })).rejects.toMatchObject({
      code: "not_found",
    });
    // Not found without a write: an unlocked UPDATE could reach a widget committed after the lock.
    expect(m.updateSet).not.toHaveBeenCalled();
  });

  describe("archived events (playa-0i3qp.11.2.42)", () => {
    const id = "11111111-1111-4111-8111-111111111111";

    it("upserts after the org KEY SHARE and the event check, on one transaction", async () => {
      await updateAdminWidget("org-1", upsert, { year: 2030, eventId: "event-1" });
      expect(m.writable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-1");
      const [org] = m.orgLock.mock.invocationCallOrder;
      const [event] = m.writable.mock.invocationCallOrder;
      const [insert] = m.values.mock.invocationCallOrder;
      expect(org).toBeLessThan(event ?? 0);
      expect(event).toBeLessThan(insert ?? 0);
    });

    it("checks an annual upsert's null event, which passes", async () => {
      await updateAdminWidget("org-1", upsert, { year: 2030 });
      expect(m.writable).toHaveBeenCalledWith(expect.anything(), "org-1", null);
    });

    it.each([
      ["delete", { action: "delete" as const, id }],
      ["toggle", { action: "toggle" as const, id, isActive: false }],
    ])("locks the widget FOR NO KEY UPDATE, then checks its event, before a %s", async (_name, operation) => {
      await updateAdminWidget("org-1", operation);
      expect(m.lockFor).toHaveBeenCalledWith("no key update");
      expect(m.writable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-1");
      const [lock] = m.lockFor.mock.invocationCallOrder;
      const [event] = m.writable.mock.invocationCallOrder;
      const [write] = (operation.action === "delete" ? m.deleteWhere : m.updateSet).mock.invocationCallOrder;
      expect(lock).toBeLessThan(event ?? 0);
      expect(event).toBeLessThan(write ?? 0);
    });

    it.each([
      ["upsert", upsert, { year: 2030, eventId: "event-1" }],
      ["delete", { action: "delete" as const, id }, undefined],
      ["toggle", { action: "toggle" as const, id, isActive: true }, undefined],
    ])("refuses a %s on an archived event without writing", async (_name, operation, scope) => {
      const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
      m.writable.mockRejectedValue(new EventReadOnlyError("event-1"));
      await expect(updateAdminWidget("org-1", operation, scope)).rejects.toBeInstanceOf(EventReadOnlyError);
      expect(m.values).not.toHaveBeenCalled();
      expect(m.deleteWhere).not.toHaveBeenCalled();
      expect(m.updateSet).not.toHaveBeenCalled();
    });
  });
});
