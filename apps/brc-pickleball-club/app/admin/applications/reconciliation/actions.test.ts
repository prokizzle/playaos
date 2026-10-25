import { beforeEach, expect, it, vi } from "vitest";
import { loadReconciliationReport } from "./actions";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  year: vi.fn(),
  sheet: vi.fn(),
  applications: vi.fn(),
  members: vi.fn(),
  diagnostic: vi.fn(),
}));
vi.mock("@sentry/nextjs", () => ({ captureMessage: mocks.diagnostic }));
vi.mock("@/lib/playaos/session", () => ({ getSession: mocks.session }));
vi.mock("@/lib/playaos/admin-context", () => ({ readAdminCampYear: mocks.year }));
vi.mock("@/lib/sheetdb/read", () => ({ listSheetdbRows: mocks.sheet }));
beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.session.mockResolvedValue({
    claims: { orgId: "camp" },
    client: { admin: { applications: { list: mocks.applications } }, members: { list: mocks.members } },
  });
  mocks.year.mockResolvedValue(2027);
  mocks.sheet.mockResolvedValue([]);
  mocks.applications.mockResolvedValue({ data: [], nextCursor: null });
  mocks.members.mockResolvedValue({ data: [], nextCursor: null });
});
it("independently guards all source reads", async () => {
  mocks.session.mockResolvedValue(null);
  expect((await loadReconciliationReport()).ok).toBe(false);
  expect(mocks.sheet).not.toHaveBeenCalled();
  expect(mocks.members).not.toHaveBeenCalled();
});
it("uses only bound read surfaces and the configured year", async () => {
  const result = await loadReconciliationReport();
  expect(result.ok).toBe(true);
  expect(mocks.applications).toHaveBeenCalledWith({ year: 2027, cursor: undefined });
  expect(mocks.members).toHaveBeenCalledWith({ cursor: undefined });
  expect(await loadReconciliationReport()).toEqual(result);
});
it("never reports unavailable source or cross-org targets as an empty successful reconciliation", async () => {
  mocks.sheet.mockRejectedValue(new Error("PII must not leak"));
  const failed = await loadReconciliationReport();
  expect(failed.ok).toBe(false);
  expect(JSON.stringify(failed)).not.toContain("PII must not leak");
  expect(mocks.diagnostic).toHaveBeenCalledWith("Reconciliation source read failed", {
    level: "warning",
    tags: { kind: "playaos", op: "reconciliation-read", code: "RECONCILIATION_SOURCE_UNAVAILABLE" },
  });
  expect(JSON.stringify(mocks.diagnostic.mock.calls)).not.toContain("PII must not leak");
  mocks.sheet.mockResolvedValue([]);
  mocks.members.mockResolvedValue({ data: [{ id: "other", orgId: "other" }], nextCursor: null });
  expect((await loadReconciliationReport()).ok).toBe(false);
});
