import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { logWarning } from "@/lib/errors/logger";
import { PlayaosDeferredError } from "@/lib/playaos/legacy-only";

const mockFrom = vi.fn();
const mockUpsert = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockFrom }),
  createClient: () => Promise.resolve({ from: mockFrom }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

const { getReminderSettings, setReminderSetting } = await import("./reminder-settings");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getReminderSettings", () => {
  it("returns all enabled types as a Set", async () => {
    const mockSelect = vi.fn().mockResolvedValue({
      data: [
        { type: "payment", enabled: true },
        { type: "onboarding", enabled: false },
        { type: "documents", enabled: true },
      ],
      error: null,
    });
    mockFrom.mockReturnValue({ select: mockSelect });

    const result = await getReminderSettings();
    expect(result.has("payment")).toBe(true);
    expect(result.has("onboarding")).toBe(false);
    expect(result.has("documents")).toBe(true);
    expect(mockFrom).toHaveBeenCalledWith("reminder_settings");
  });

  it("throws on DB error (fail-loud so cron route can 5xx)", async () => {
    const mockSelect = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "boom" },
    });
    mockFrom.mockReturnValue({ select: mockSelect });

    await expect(getReminderSettings()).rejects.toThrow(/Failed to load reminder settings/);
  });

  it("returns empty Set when data is null, no error", async () => {
    const mockSelect = vi.fn().mockResolvedValue({
      data: null,
      error: null,
    });
    mockFrom.mockReturnValue({ select: mockSelect });

    const result = await getReminderSettings();
    expect(result.size).toBe(0);
  });
});

describe("setReminderSetting", () => {
  it("upserts the enabled value for a type with onConflict on type", async () => {
    mockUpsert.mockResolvedValue({ error: null });
    mockFrom.mockReturnValue({ upsert: mockUpsert });

    const result = await setReminderSetting("payment", true);
    expect(result).toEqual({});
    expect(mockFrom).toHaveBeenCalledWith("reminder_settings");
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "payment",
        enabled: true,
        updated_at: expect.any(String),
      }),
      { onConflict: "type" },
    );
  });

  it("returns error on DB failure", async () => {
    mockUpsert.mockResolvedValue({ error: { message: "permission denied" } });
    mockFrom.mockReturnValue({ upsert: mockUpsert });

    const result = await setReminderSetting("payment", true);
    expect(result.error).toBe("permission denied");
  });
});

describe("reminder settings under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    backendFlag.backend = "playaos";
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("getReminderSettings throws PlayaosDeferredError without querying legacy", async () => {
    await expect(getReminderSettings()).rejects.toBeInstanceOf(PlayaosDeferredError);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("setReminderSetting returns an explicit error without writing legacy", async () => {
    const result = await setReminderSetting("payment", true);

    expect(result.error).toMatch(/PLAYAOS_BACKEND=playaos/);
    expect(mockFrom).not.toHaveBeenCalled();
    expect(vi.mocked(logWarning)).toHaveBeenCalledWith(expect.stringContaining("Reminder settings"), {
      action: "setReminderSetting.skipped.playaosBackend",
      extra: { type: "payment" },
    });
  });
});
