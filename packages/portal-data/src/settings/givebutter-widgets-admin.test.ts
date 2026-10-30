import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  year: vi.fn(),
  orderBy: vi.fn(),
  selectWhere: vi.fn(),
  values: vi.fn(),
  upsert: vi.fn(),
  deleteWhere: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  returning: vi.fn(),
}));
/** Record a builder call, then hand back the next link of the chain. */
function tap<T>(spy: (...args: unknown[]) => unknown, next: T) {
  return (...args: unknown[]) => {
    spy(...args);
    return next;
  };
}
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: tap(m.selectWhere, { orderBy: m.orderBy }) }) }),
    insert: () => ({ values: tap(m.values, { onConflictDoUpdate: m.upsert }) }),
    delete: () => ({ where: tap(m.deleteWhere, { returning: m.returning }) }),
    update: () => ({ set: tap(m.updateSet, { where: tap(m.updateWhere, { returning: m.returning }) }) }),
  },
}));
vi.mock("drizzle-orm", () => ({
  and: (...c: unknown[]) => ({ and: c }),
  asc: (c: unknown) => ({ asc: c }),
  eq: (col: unknown, val: unknown) => ({ eq: [col, val] }),
  isNull: (col: unknown) => ({ isNull: col }),
}));
vi.mock("@playa-os/db/schema", () => ({
  givebutterWidgets: new Proxy({}, { get: (_t, key) => `givebutterWidgets.${String(key)}` }),
}));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.year }));

const { getAdminWidgets, updateAdminWidget, widgetOperationSchema } = await import("./givebutter-widgets-admin");

beforeEach(() => {
  vi.resetAllMocks();
  m.year.mockResolvedValue({ year: 2030 });
  m.orderBy.mockResolvedValue([{ id: "w1", category: "dues", tierKey: "base" }]);
  m.upsert.mockResolvedValue(undefined);
  m.returning.mockResolvedValue([{ id: "w1" }]);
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
  it("lists the active year's widgets for this camp only", async () => {
    await expect(getAdminWidgets("org-1")).resolves.toEqual({
      year: 2030,
      widgets: [{ id: "w1", category: "dues", tierKey: "base" }],
    });
    expect(m.selectWhere).toHaveBeenCalledWith({
      and: [
        { eq: ["givebutterWidgets.orgId", "org-1"] },
        { eq: ["givebutterWidgets.year", 2030] },
        { isNull: "givebutterWidgets.eventId" },
      ],
    });
  });

  it("refuses when the camp has no active year", async () => {
    m.year.mockResolvedValue(null);
    await expect(getAdminWidgets("org-1")).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("updateAdminWidget", () => {
  it("upserts into the active year, reactivating an existing widget for the same key", async () => {
    await expect(
      updateAdminWidget("org-1", { action: "upsert", category: "dues", tierKey: "base", widgetId: "w9", label: "B" }),
    ).resolves.toEqual({ success: true });
    expect(m.values).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", year: 2030, category: "dues", tierKey: "base", isActive: true }),
    );
    expect(m.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        targetWhere: { isNull: "givebutterWidgets.eventId" },
        set: expect.objectContaining({ widgetId: "w9", label: "B", isActive: true }),
      }),
    );
  });

  it("does not upsert without an active year", async () => {
    m.year.mockResolvedValue(null);
    await expect(
      updateAdminWidget("org-1", { action: "upsert", category: "dues", tierKey: "base", widgetId: "w9", label: null }),
    ).rejects.toMatchObject({ code: "conflict" });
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

    m.returning.mockResolvedValue([]);
    await expect(updateAdminWidget("org-2", { action: "toggle", id, isActive: true })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
