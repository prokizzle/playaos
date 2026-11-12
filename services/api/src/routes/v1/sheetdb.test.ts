import { OpenAPIHono } from "@hono/zod-openapi";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sync: vi.fn(),
  key: vi.fn(),
  verify: vi.fn(),
  profile: vi.fn(),
  resolve: vi.fn(),
  active: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: mocks.resolve,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/sheetdb/service", () => ({ syncGoogleSheets: mocks.sync }));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.active }));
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

function request(token = true, query = "") {
  const app = new OpenAPIHono();
  app.onError(errorHandler);
  app.route("/", sheetdbRouter);
  return app.request(`/admin/bookkeeping/sheets/sync${query}`, {
    method: "POST",
    headers: { Authorization: "Bearer pk_live_test", ...(token ? { "X-PlayaOS-Member-Token": "verified" } : {}) },
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.key.mockResolvedValue({ orgId: "camp-a", scopes: ["members:write"], keyId: "key", plan: "free" });
  mocks.verify.mockResolvedValue({ ok: true, claims: { sub: "11111111-1111-4111-8111-111111111111" } });
  mocks.profile.mockResolvedValue({ id: "profile", role: "admin", status: "active" });
  mocks.resolve.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  mocks.active.mockResolvedValue({ year: 2027 });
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
  expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({ orgId: "camp-a", year: 2027 }));
  expect(mocks.sync).toHaveBeenCalledWith("camp-a", { year: 2027 });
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
  mocks.active.mockResolvedValue(null);
  const res = await request();
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({
    error: "Configure an active camp year before syncing Google Sheets",
    code: "SHEETDB_NOT_ENABLED",
  });
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(mocks.sync).not.toHaveBeenCalled();
});

describe("event scope (ADR-132)", () => {
  const EVENT = "22222222-2222-4222-8222-222222222222";
  const OTHER = "33333333-3333-4333-8333-333333333333";
  const event = (id: string) => ({ id, name: id, slug: id, startDate: "2027-08-29", endDate: null });

  it("exports an explicit event with its start year", async () => {
    mocks.resolve.mockResolvedValue({ status: "event", event: event(EVENT) });
    mocks.sync.mockResolvedValue({ year: 2027, eventId: EVENT, tabs: [] });
    expect((await request(true, `?eventId=${EVENT}`)).status).toBe(200);
    expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({ orgId: "camp-a", eventId: EVENT }));
    expect(mocks.sync).toHaveBeenCalledWith("camp-a", { year: 2027, eventId: EVENT });
  });

  it("still syncs an archived event: a sheets sync is reconciliation and stays open (ADR-128/132)", async () => {
    // Arrange
    mocks.resolve.mockResolvedValue({ status: "event", event: { ...event(EVENT), status: "archived" } });
    mocks.sync.mockResolvedValue({ year: 2027, eventId: EVENT, tabs: [] });

    // Act
    const res = await request(true, `?eventId=${EVENT}`);

    // Assert
    expect(res.status).toBe(200);
    expect(mocks.sync).toHaveBeenCalledWith("camp-a", { year: 2027, eventId: EVENT });
  });

  it("exports the single event a year-only request matches", async () => {
    mocks.resolve.mockResolvedValue({ status: "event", event: event(EVENT) });
    expect((await request(true, "?year=2027")).status).toBe(200);
    expect(mocks.sync).toHaveBeenCalledWith("camp-a", { year: 2027, eventId: EVENT });
  });

  it("exports the active year with no event on the annual path", async () => {
    expect((await request(true, "?year=2027")).status).toBe(200);
    expect(mocks.sync).toHaveBeenCalledWith("camp-a", { year: 2027 });
  });

  it("refuses an eventless year that is not the active camp year before clearing any tab", async () => {
    const res = await request(true, "?year=2026");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION", details: { fields: { year: expect.any(String) } } });
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("refuses an ambiguous year with 409 before clearing any tab", async () => {
    mocks.resolve.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event(EVENT), event(OTHER)] });
    const res = await request(true, "?year=2027");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("exports the active year's single event when no scope is sent", async () => {
    mocks.resolve.mockResolvedValue({ status: "event", event: event(EVENT) });
    expect((await request()).status).toBe(200);
    expect(mocks.sync).toHaveBeenCalledWith("camp-a", { year: 2027, eventId: EVENT });
  });

  it("refuses with 409 before clearing any tab when no scope is sent and the active year has two events", async () => {
    mocks.resolve.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event(EVENT), event(OTHER)] });
    const res = await request();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("rejects an event from another organization with 404", async () => {
    mocks.resolve.mockResolvedValue({ status: "event_not_found", eventId: OTHER });
    expect((await request(true, `?eventId=${OTHER}`)).status).toBe(404);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("checks the admin member before resolving any event", async () => {
    mocks.profile.mockResolvedValue({ id: "profile", role: "member", status: "active" });
    expect((await request(true, `?eventId=${EVENT}`)).status).toBe(403);
    expect(mocks.resolve).not.toHaveBeenCalled();
  });
});
