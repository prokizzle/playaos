import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  backend: vi.fn(() => "playaos" as "legacy" | "playaos"),
  global: vi.fn(() => "legacy" as "legacy" | "playaos"),
  sync: vi.fn().mockResolvedValue({ year: 2026, tabs: [{ name: "Members", rows: 3 }] }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: mocks.global, resolveBackend: mocks.backend }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => ({ bookkeeping: { syncGoogleSheets: mocks.sync } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => {
    throw new Error("Legacy forbidden");
  },
}));
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: () => {
    throw new Error("Legacy auth forbidden");
  },
}));
vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => ({ success: true, data: await fn() }),
}));

import { syncGoogleSheets } from "./sheets-actions";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.backend.mockReturnValue("playaos");
  mocks.global.mockReturnValue("legacy");
});

it("syncs through verified member-admin facade without legacy auth or SheetDB env", async () => {
  expect(await syncGoogleSheets()).toEqual({
    success: true,
    data: { year: 2026, tabs: [{ name: "Members", rows: 3 }] },
  });
  expect(mocks.sync).toHaveBeenCalledOnce();
});

it("honors a legacy bookkeeping override without recursively calling the facade", async () => {
  mocks.global.mockReturnValue("playaos");
  mocks.backend.mockReturnValue("legacy");
  await expect(syncGoogleSheets()).rejects.toThrow("Legacy auth forbidden");
  expect(mocks.sync).not.toHaveBeenCalled();
  expect(mocks.backend).toHaveBeenCalledWith("bookkeeping");
});
