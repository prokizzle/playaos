import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), sync: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mocks.admin }));
vi.mock("@playa-os/portal-data/sheetdb/service", () => ({ syncGoogleSheets: mocks.sync }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { SheetdbError } from "@playa-os/portal-data/sheetdb/errors";

import { syncAllGoogleSheets } from "./sheets-actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.admin.mockResolvedValue({ orgId: "camp-a" });
});
it("syncs all tabs for the verified admin camp", async () => {
  const data = { year: 2027, tabs: Array.from({ length: 7 }, (_, i) => ({ name: `Tab ${i}`, rows: i })) };
  mocks.sync.mockResolvedValue(data);
  expect(await syncAllGoogleSheets()).toEqual({ success: true, data });
  expect(mocks.sync).toHaveBeenCalledWith("camp-a");
});
it("does not sync when admin verification fails", async () => {
  mocks.admin.mockRejectedValue(new Error("denied"));
  expect((await syncAllGoogleSheets()).success).toBe(false);
  expect(mocks.sync).not.toHaveBeenCalled();
});
it("preserves safe repair instructions from a partial tab failure", async () => {
  mocks.sync.mockRejectedValue(new SheetdbError("Failed: Menu — add a header row to that tab"));
  expect(await syncAllGoogleSheets()).toMatchObject({
    success: false,
    error: "Failed: Menu — add a header row to that tab",
  });
});
