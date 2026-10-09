import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSheetdbConfig: vi.fn(),
  getActiveYear: vi.fn(),
  buildUnifiedExportTabs: vi.fn(),
  sync: vi.fn(),
  sheetdb: vi.fn(),
}));

vi.mock("./config", () => ({ requireSheetdbConfig: mocks.requireSheetdbConfig }));
vi.mock("../queries/active-year", () => ({ getActiveYear: mocks.getActiveYear }));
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
    expect(mocks.buildUnifiedExportTabs).toHaveBeenCalledWith("org-1", 2026);
    expect(mocks.sheetdb).toHaveBeenCalledWith("api-1");
    expect(mocks.sync.mock.calls).toEqual([
      [[{ Name: "Ada" }], "Members"],
      [[], "Shift signups"],
    ]);
    expect(result).toEqual({
      year: 2026,
      tabs: [
        { name: "Members", rows: 1 },
        { name: "Shift signups", rows: 0 },
      ],
    });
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
