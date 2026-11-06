import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSheetdbConfig: vi.fn(),
  getActiveYear: vi.fn(),
  resolveEventScope: vi.fn(),
  buildUnifiedExportTabs: vi.fn(),
  sync: vi.fn(),
  sheetdb: vi.fn(),
}));

vi.mock("./config", () => ({ requireSheetdbConfig: mocks.requireSheetdbConfig }));
vi.mock("../queries/active-year", () => ({ getActiveYear: mocks.getActiveYear }));
vi.mock("../org/event-scope", () => ({ resolveEventScope: mocks.resolveEventScope }));
vi.mock("./unified-export", () => ({ buildUnifiedExportTabs: mocks.buildUnifiedExportTabs }));
vi.mock("./client", () => ({
  sheetdb: (apiId: string) => {
    mocks.sheetdb(apiId);
    return { sync: mocks.sync };
  },
}));

import { SheetdbError, SheetdbNotEnabledError, SheetdbSheetNotFoundError } from "./errors";
import { syncGoogleSheets } from "./service";

const TABS = [
  { sheetName: "Members", rows: [{ Name: "Ada" }] },
  { sheetName: "Shift signups", rows: [] },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireSheetdbConfig.mockResolvedValue({ apiId: "api-1" });
  mocks.getActiveYear.mockResolvedValue({ year: 2026 });
  mocks.resolveEventScope.mockImplementation(async ({ year }: { year: number }) => ({ status: "annual", year }));
  mocks.buildUnifiedExportTabs.mockResolvedValue(TABS);
  mocks.sync.mockResolvedValue(undefined);
});

describe("syncGoogleSheets", () => {
  it("refuses to run when the camp has no active integration", async () => {
    mocks.requireSheetdbConfig.mockRejectedValue(new SheetdbNotEnabledError());
    await expect(syncGoogleSheets("org-1")).rejects.toBeInstanceOf(SheetdbNotEnabledError);
    expect(mocks.buildUnifiedExportTabs).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("refuses to clear any tab when no camp year is active", async () => {
    mocks.getActiveYear.mockResolvedValue(null);
    await expect(syncGoogleSheets("org-1")).rejects.toThrow("active camp year");
    expect(mocks.buildUnifiedExportTabs).not.toHaveBeenCalled();
    expect(mocks.sheetdb).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("builds the active year's tabs and syncs each one in order", async () => {
    const result = await syncGoogleSheets("org-1");

    expect(mocks.getActiveYear).toHaveBeenCalledWith("org-1");
    expect(mocks.buildUnifiedExportTabs).toHaveBeenCalledWith("org-1", 2026, undefined);
    expect(mocks.sheetdb).toHaveBeenCalledWith("api-1");
    expect(mocks.sync.mock.calls).toEqual([
      [[{ Name: "Ada" }], "Members"],
      [[], "Shift signups"],
    ]);
    expect(result).toEqual({
      year: 2026,
      eventId: null,
      tabs: [
        { name: "Members", rows: 1 },
        { name: "Shift signups", rows: 0 },
      ],
    });
  });

  it("exports the active year's single event when no scope is sent", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: { id: "event-1" } });
    const result = await syncGoogleSheets("org-1");

    expect(mocks.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2026 });
    expect(mocks.buildUnifiedExportTabs).toHaveBeenCalledWith("org-1", 2026, "event-1");
    expect(result).toMatchObject({ year: 2026, eventId: "event-1" });
  });

  it("refuses to clear any tab when the active year has several events", async () => {
    mocks.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2026,
      candidates: [{ id: "event-1" }, { id: "event-2" }],
    });
    await expect(syncGoogleSheets("org-1")).rejects.toBeInstanceOf(SheetdbNotEnabledError);
    expect(mocks.buildUnifiedExportTabs).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("exports a resolved event without consulting the active year", async () => {
    const result = await syncGoogleSheets("org-1", { year: 2027, eventId: "event-2" });

    expect(mocks.getActiveYear).not.toHaveBeenCalled();
    expect(mocks.buildUnifiedExportTabs).toHaveBeenCalledWith("org-1", 2027, "event-2");
    expect(result).toMatchObject({ year: 2027, eventId: "event-2" });
  });

  it("exports an explicit camp year on the annual path", async () => {
    await syncGoogleSheets("org-1", { year: 2025 });

    expect(mocks.getActiveYear).not.toHaveBeenCalled();
    expect(mocks.buildUnifiedExportTabs).toHaveBeenCalledWith("org-1", 2025, undefined);
  });

  it("keeps going after a tab fails, then reports the synced and failed tabs", async () => {
    mocks.sync.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new SheetdbSheetNotFoundError("Shift signups"));

    const err = await syncGoogleSheets("org-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SheetdbError);
    expect((err as Error).message).toContain("Synced: Members");
    expect((err as Error).message).toContain("Shift signups");
    expect((err as Error).message).toContain("add a tab with that exact name");
    expect(mocks.sync).toHaveBeenCalledTimes(2);
  });
});
