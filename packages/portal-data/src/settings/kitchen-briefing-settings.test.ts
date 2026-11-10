import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const makeValuesResult = () => {
    const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
    return Object.assign(Promise.resolve(undefined), { onConflictDoUpdate });
  };
  const insertChain = { values: vi.fn(() => makeValuesResult()) };
  return {
    query: {
      kitchenBriefingSettings: { findFirst: vi.fn() },
    },
    insert: vi.fn(() => insertChain),
    insertChain,
  };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  kitchenBriefingSettings: {
    orgId: "kbs.orgId",
    enabled: "kbs.enabled",
    recipientEmail: "kbs.recipientEmail",
  },
}));
vi.mock("drizzle-orm", () => ({
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
}));

const { getKitchenBriefingSetting, setKitchenBriefingSetting } = await import("./kitchen-briefing-settings");

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.query.kitchenBriefingSettings.findFirst.mockResolvedValue(undefined);
});

describe("getKitchenBriefingSetting", () => {
  it("defaults to disabled with null recipient when no row exists", async () => {
    await expect(getKitchenBriefingSetting("org-1")).resolves.toEqual({
      enabled: false,
      recipientEmail: null,
    });
  });

  it("returns the stored row, trimming blank recipient to null", async () => {
    dbMock.query.kitchenBriefingSettings.findFirst.mockResolvedValue({
      enabled: true,
      recipientEmail: "  kitchen@camp.example  ",
    });
    await expect(getKitchenBriefingSetting("org-1")).resolves.toEqual({
      enabled: true,
      recipientEmail: "kitchen@camp.example",
    });

    dbMock.query.kitchenBriefingSettings.findFirst.mockResolvedValue({
      enabled: true,
      recipientEmail: "   ",
    });
    await expect(getKitchenBriefingSetting("org-1")).resolves.toEqual({
      enabled: true,
      recipientEmail: null,
    });
  });
});

describe("setKitchenBriefingSetting", () => {
  it("upserts enabled + recipient for the org", async () => {
    const result = await setKitchenBriefingSetting("org-1", {
      enabled: true,
      recipientEmail: " lead@camp.example ",
    });
    expect(result).toEqual({});
    expect(dbMock.insert).toHaveBeenCalled();
    expect(dbMock.insertChain.values).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        enabled: true,
        recipientEmail: "lead@camp.example",
      }),
    );
  });

  it("stores null when recipient is blank", async () => {
    await setKitchenBriefingSetting("org-1", { enabled: false, recipientEmail: "  " });
    expect(dbMock.insertChain.values).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false, recipientEmail: null }),
    );
  });

  it("rejects invalid recipient emails before upserting", async () => {
    const result = await setKitchenBriefingSetting("org-1", {
      enabled: true,
      recipientEmail: "not-an-email",
    });
    expect(result).toEqual({ error: "Recipient must be a valid email address" });
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("propagates database failures instead of wrapping them as validation errors", async () => {
    const onConflictDoUpdate = vi.fn().mockRejectedValue(new Error("relation does not exist"));
    dbMock.insertChain.values.mockReturnValueOnce(Object.assign(Promise.resolve(undefined), { onConflictDoUpdate }));
    await expect(
      setKitchenBriefingSetting("org-1", { enabled: true, recipientEmail: "lead@camp.example" }),
    ).rejects.toThrow("relation does not exist");
  });
});
