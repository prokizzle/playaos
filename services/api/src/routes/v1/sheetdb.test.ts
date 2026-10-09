import { OpenAPIHono } from "@hono/zod-openapi";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ sync: vi.fn(), key: vi.fn(), verify: vi.fn(), profile: vi.fn() }));
vi.mock("@playa-os/portal-data/sheetdb/service", () => ({ syncGoogleSheets: mocks.sync }));
vi.mock("@playa-os/db", () => ({
  validateApiKey: mocks.key,
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: mocks.profile,
  InvalidApiKeyError: class extends Error {},
}));
vi.mock("@playa-os/auth", () => ({ verifySupabaseJwt: mocks.verify }));
vi.mock("../../middleware/rate-limit", () => ({
  rateLimitByPlan: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));

import { SheetdbError, SheetdbNotEnabledError } from "@playa-os/portal-data/sheetdb/errors";

import { errorHandler } from "../../middleware/error-handler";
import { sheetdbRouter } from "./sheetdb";

function request(token = true) {
  const app = new OpenAPIHono();
  app.onError(errorHandler);
  app.route("/", sheetdbRouter);
  return app.request("/admin/bookkeeping/sheets/sync", {
    method: "POST",
    headers: { Authorization: "Bearer pk_live_test", ...(token ? { "X-PlayaOS-Member-Token": "verified" } : {}) },
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.key.mockResolvedValue({ orgId: "camp-a", scopes: ["members:write"], keyId: "key", plan: "free" });
  mocks.verify.mockResolvedValue({ ok: true, claims: { sub: "11111111-1111-4111-8111-111111111111" } });
  mocks.profile.mockResolvedValue({ id: "profile", role: "admin", status: "active" });
});
it("returns all seven completed tabs and binds export to the verified key org", async () => {
  const result = {
    year: 2027,
    tabs: ["Members", "Shifts", "Shelters", "Power", "Headcount", "Dietary", "Menu"].map((name) => ({ name, rows: 3 })),
  };
  mocks.sync.mockResolvedValue(result);
  const res = await request();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(result);
  expect(mocks.sync).toHaveBeenCalledWith("camp-a");
});
it("requires a member token", async () => {
  expect((await request(false)).status).toBe(401);
  expect(mocks.sync).not.toHaveBeenCalled();
});
it.each(["member", "applicant"])("rejects %s", async (role) => {
  mocks.profile.mockResolvedValue({ id: "profile", role, status: "active" });
  expect((await request()).status).toBe(403);
  expect(mocks.sync).not.toHaveBeenCalled();
});
it("rejects inactive admin and missing write scope", async () => {
  mocks.profile.mockResolvedValue({ id: "profile", role: "admin", status: "inactive" });
  expect((await request()).status).toBe(403);
  mocks.profile.mockResolvedValue({ id: "profile", role: "admin", status: "active" });
  mocks.key.mockResolvedValue({ orgId: "camp-a", scopes: ["members:read"], keyId: "key", plan: "free" });
  expect((await request()).status).toBe(403);
  expect(mocks.sync).not.toHaveBeenCalled();
});
it("preserves actionable partial-failure messages", async () => {
  mocks.sync.mockRejectedValue(
    new SheetdbError("Google Sheets sync incomplete. Synced: Members. Failed: Menu — add a header row to that tab"),
  );
  const res = await request();
  expect(res.status).toBe(502);
  expect((await res.json()).error).toContain("add a header row");
});
it("reports a missing camp integration as setup failure", async () => {
  mocks.sync.mockRejectedValue(new SheetdbNotEnabledError());
  expect((await request()).status).toBe(403);
});
it("never exports for an invalid member token", async () => {
  mocks.verify.mockResolvedValue({ ok: false, reason: "expired" });
  expect((await request()).status).toBe(401);
  expect(mocks.sync).not.toHaveBeenCalled();
});
it("rejects a verified identity outside the API key camp", async () => {
  mocks.profile.mockResolvedValue(null);
  expect((await request()).status).toBe(403);
  expect(mocks.profile).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "camp-a");
  expect(mocks.sync).not.toHaveBeenCalled();
});
it("supports an active super admin", async () => {
  mocks.profile.mockResolvedValue({ id: "profile", role: "super_admin", status: "active" });
  mocks.sync.mockResolvedValue({ year: 2027, tabs: [] });
  expect((await request()).status).toBe(200);
});

it("reports a missing active camp year as an actionable setup failure", async () => {
  mocks.sync.mockRejectedValue(
    new SheetdbNotEnabledError("Configure an active camp year before syncing Google Sheets"),
  );
  const res = await request();
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({
    error: "Configure an active camp year before syncing Google Sheets",
    code: "SHEETDB_NOT_ENABLED",
  });
});
