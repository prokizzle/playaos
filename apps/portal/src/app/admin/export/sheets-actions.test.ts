import { beforeEach, expect, it, vi } from "vitest";

/**
 * The Sheets sync follows the scope the export page rendered (playa-0i3qp.11.2.56): the token is
 * re-authorized and turned into a resolved scope, so event A selected syncs A only and the
 * active camp year is never consulted. A no-event org keeps the camp-year export.
 */
const mocks = vi.hoisted(() => ({ admin: vi.fn(), resolve: vi.fn(), sync: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mocks.admin }));
vi.mock("@/lib/admin-rendered-scope", () => ({ resolveAdminReadScope: mocks.resolve }));
vi.mock("@playa-os/portal-data/sheetdb/service", () => ({ syncGoogleSheets: mocks.sync }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { SheetdbError } from "@playa-os/portal-data/sheetdb/errors";

import { syncAllGoogleSheets } from "./sheets-actions";

const CALLER = { orgId: "camp-a", profileId: "admin-1", role: "admin" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.admin.mockResolvedValue(CALLER);
  mocks.resolve.mockResolvedValue({ kind: "annual", year: 2027 });
});

it("syncs the camp year for an org with no events", async () => {
  const data = {
    year: 2027,
    eventId: null,
    tabs: Array.from({ length: 7 }, (_, i) => ({ name: `Tab ${i}`, rows: i })),
  };
  mocks.sync.mockResolvedValue(data);
  expect(await syncAllGoogleSheets("annual:2027")).toEqual({ success: true, data });
  expect(mocks.resolve).toHaveBeenCalledWith(CALLER, "annual:2027");
  expect(mocks.sync).toHaveBeenCalledWith("camp-a", { year: 2027 });
});

it("syncs only event A when event A is selected", async () => {
  mocks.resolve.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2027 });
  mocks.sync.mockResolvedValue({ year: 2027, eventId: "event-a", tabs: [] });

  await syncAllGoogleSheets("event-a");

  expect(mocks.resolve).toHaveBeenCalledWith(CALLER, "event-a");
  expect(mocks.sync).toHaveBeenCalledTimes(1);
  expect(mocks.sync).toHaveBeenCalledWith("camp-a", { year: 2027, eventId: "event-a" });
});

it("does not sync when admin verification fails", async () => {
  mocks.admin.mockRejectedValue(new Error("denied"));
  expect((await syncAllGoogleSheets("annual:2027")).success).toBe(false);
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(mocks.sync).not.toHaveBeenCalled();
});

it("does not sync a token that no longer resolves", async () => {
  mocks.resolve.mockRejectedValue(new Error("Event scope is no longer current"));
  expect((await syncAllGoogleSheets("event-b")).success).toBe(false);
  expect(mocks.sync).not.toHaveBeenCalled();
});

it("preserves safe repair instructions from a partial tab failure", async () => {
  mocks.sync.mockRejectedValue(new SheetdbError("Failed: Menu — add a header row to that tab"));
  expect(await syncAllGoogleSheets("annual:2027")).toMatchObject({
    success: false,
    error: "Failed: Menu — add a header row to that tab",
  });
});
