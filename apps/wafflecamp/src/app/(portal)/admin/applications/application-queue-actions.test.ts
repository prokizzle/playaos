import { beforeEach, expect, it, vi } from "vitest";

const { requireAdmin, list } = vi.hoisted(() => ({ requireAdmin: vi.fn(), list: vi.fn() }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosAdmin: requireAdmin }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { loadApplicationQueue } from "./application-queue-actions";

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockReset().mockResolvedValue({ applications: { listAdmin: list } });
  list.mockReset().mockResolvedValue([{ id: "app" }]);
});
it("loads the verified admin's exact filtered group without broadening the URL filters", async () => {
  const filters = { status: "pending", search: "ada", virginBurner: false, hasReferral: true };
  expect(await loadApplicationQueue(filters)).toMatchObject({ success: true, data: [{ id: "app" }] });
  expect(list).toHaveBeenCalledWith(filters);
});
it("returns serializable admin failures without reading an unauthenticated queue", async () => {
  requireAdmin.mockRejectedValue(new Error("Admin required"));
  expect(await loadApplicationQueue({})).toMatchObject({ success: false, error: "Admin required" });
  expect(list).not.toHaveBeenCalled();
});
it("preserves canonical reload outages as failures instead of empty success", async () => {
  list.mockRejectedValue(new Error("API unavailable"));
  expect(await loadApplicationQueue({ status: "pending" })).toMatchObject({ success: false, error: "API unavailable" });
});
it("rejects malformed filters before contacting the API", async () => {
  expect(await loadApplicationQueue({ hasReferral: "yes" } as unknown as { hasReferral: boolean })).toMatchObject({
    success: false,
    code: "VALIDATION",
  });
  expect(list).not.toHaveBeenCalled();
});
