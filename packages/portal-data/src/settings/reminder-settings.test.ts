import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const makeValuesResult = () => {
    const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);
    const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
    return Object.assign(Promise.resolve(undefined), { onConflictDoNothing, onConflictDoUpdate });
  };
  const insertChain = { values: vi.fn(() => makeValuesResult()) };
  return {
    query: {
      reminderSettings: { findMany: vi.fn() },
    },
    insert: vi.fn(() => insertChain),
    insertChain,
  };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  reminderSettings: {
    orgId: "rs.orgId",
    type: "rs.type",
    enabled: "rs.enabled",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

const { getEnabledReminderTypes, isReminderType, listReminderSettings, REMINDER_TYPES, setReminderSetting } =
  await import("./reminder-settings");

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.query.reminderSettings.findMany.mockResolvedValue([]);
});

describe("REMINDER_TYPES", () => {
  it("lists the seven Waffles reminder types", () => {
    expect(REMINDER_TYPES).toEqual([
      "payment",
      "onboarding",
      "documents",
      "logistics_undecided",
      "photo_avatar",
      "photo_fullsize",
      "attendance_nudge",
    ]);
  });

  it("validates type strings", () => {
    expect(isReminderType("payment")).toBe(true);
    expect(isReminderType("nope")).toBe(false);
  });
});

describe("getEnabledReminderTypes", () => {
  it("returns only enabled types for the org", async () => {
    dbMock.query.reminderSettings.findMany.mockResolvedValue([{ type: "payment" }, { type: "documents" }]);

    const enabled = await getEnabledReminderTypes("org-1");

    expect(enabled).toEqual(new Set(["payment", "documents"]));
    expect(dbMock.insert).toHaveBeenCalled();
  });

  it("fails closed on DB errors", async () => {
    dbMock.insert.mockImplementationOnce(() => {
      throw new Error("db down");
    });

    await expect(getEnabledReminderTypes("org-1")).resolves.toEqual(new Set());
  });
});

describe("listReminderSettings", () => {
  it("returns all types with labels, defaulting missing rows to off", async () => {
    dbMock.query.reminderSettings.findMany.mockResolvedValue([{ type: "payment", enabled: true }]);

    const rows = await listReminderSettings("org-1");

    expect(rows).toHaveLength(7);
    expect(rows.find((r) => r.type === "payment")).toEqual({
      type: "payment",
      enabled: true,
      label: "Payment / dues balance",
    });
    expect(rows.find((r) => r.type === "onboarding")?.enabled).toBe(false);
  });
});

describe("setReminderSetting", () => {
  it("upserts the org/type row", async () => {
    const result = await setReminderSetting("org-1", "payment", true);
    expect(result).toEqual({});
    expect(dbMock.insert).toHaveBeenCalled();
  });
});
