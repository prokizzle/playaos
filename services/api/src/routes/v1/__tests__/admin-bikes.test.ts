import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  key: vi.fn(),
  run: vi.fn(),
  resolve: vi.fn(),
  campYear: vi.fn(),
  activeYear: vi.fn(),
}));
// The services/api resolver (resolveOptionalEventStorageYear) runs for real; only its reads are
// stubbed: the event resolution, the event's camp-year mapping and the configured camp year.
vi.mock("@playa-os/portal-data/org/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: mocks.resolve,
  getEventCampYear: mocks.campYear,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.activeYear }));
vi.mock("@playa-os/db", async () => ({
  ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
  validateApiKey: mocks.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/members/admin-bikes", () => ({
  runAdminBikeOperation: mocks.run,
  AdminBikeError: class extends Error {
    constructor(
      public code: string,
      message: string,
      public reason?: string,
    ) {
      super(message);
    }
  },
}));

const { adminBikesRouter } = await import("../admin-bikes");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asInactiveAdmin, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
adminBikesRouter.onError(errorHandler);
const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const key = { Authorization: "Bearer pk_live_test" };
const headers = { ...key, ...MEMBER_HEADER, "Content-Type": "application/json" };
const body = { action: "checkout", rentalId: id, bikeInventoryId: id };
function request(payload = body, requestHeaders: Record<string, string> = headers) {
  return adminBikesRouter.request("/admin/bikes/operations", {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(payload),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  mocks.key.mockResolvedValue({
    orgId: "org-a",
    keyId: "key-a",
    scopes: ["members:write", "emails:write"],
  });
  mocks.run.mockResolvedValue({ success: true });
});
describe("admin bike operations", () => {
  it("requires a member session", async () => {
    expect((await request(body, { ...key, "Content-Type": "application/json" })).status).toBe(401);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it.each([asMember, asInactiveAdmin])("rejects ordinary members and inactive admins", async (setActor) => {
    setActor();
    expect((await request()).status).toBe(403);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("binds the operation to verified organization and actor", async () => {
    expect((await request()).status).toBe(200);
    expect(mocks.run).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, body);
  });
  it("rejects missing write scope", async () => {
    mocks.key.mockResolvedValue({ orgId: "org-a", keyId: "key-a", scopes: ["members:read"] });
    expect((await request()).status).toBe(403);
  });
  it("rejects arbitrary actor fields", async () => {
    expect((await request({ ...body, actorId: id } as typeof body)).status).toBe(400);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("separately requires email scope for notification operations", async () => {
    mocks.key.mockResolvedValue({ orgId: "org-a", keyId: "key-a", scopes: ["members:write"] });
    const response = await adminBikesRouter.request("/admin/bikes/operations", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "nudge_interest" }),
    });
    expect(response.status).toBe(403);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  describe("nudge_interest scope (ADR-132, playa-0i3qp.11.4.21)", () => {
    const event = { id, name: "Burn", slug: "burn", startDate: "2031-08-30", endDate: null, status: "published" };
    const nudge = (payload: Record<string, unknown> = { action: "nudge_interest" }) =>
      adminBikesRouter.request("/admin/bikes/operations", { method: "POST", headers, body: JSON.stringify(payload) });
    const nudged = (scope: { eventId: string | null; year: number }) =>
      expect(mocks.run).toHaveBeenCalledWith("org-a", expect.any(String), { action: "nudge_interest", scope });
    beforeEach(() => {
      mocks.key.mockResolvedValue({
        orgId: "org-a",
        keyId: "key-a",
        scopes: ["members:write", "emails:write"],
      });
      mocks.run.mockResolvedValue({ success: true, sent: 0, failed: 0 });
      mocks.resolve.mockReset().mockResolvedValue({ status: "event", event });
      mocks.campYear.mockReset().mockResolvedValue(2031);
      mocks.activeYear.mockReset().mockResolvedValue({ year: 2031 });
    });

    it("resolves an unscoped request through the configured camp year", async () => {
      expect((await nudge()).status).toBe(200);
      expect(mocks.resolve).toHaveBeenCalledWith({ orgId: "org-a", year: 2031, eventId: undefined });
      nudged({ eventId: id, year: 2031 });
    });

    it("is 400 and sends nothing with no scope and no configured camp year", async () => {
      mocks.activeYear.mockResolvedValue(null);
      expect((await nudge()).status).toBe(400);
      expect(mocks.run).not.toHaveBeenCalled();
    });

    it("nudges an eventId-only event at its mapped camp year, not its start year", async () => {
      mocks.resolve.mockResolvedValue({ status: "event", event: { ...event, startDate: "2032-01-02" } });
      expect((await nudge({ action: "nudge_interest", eventId: id })).status).toBe(200);
      nudged({ eventId: id, year: 2031 });
    });

    it("keeps the mapped camp year when the request sends the event's start year", async () => {
      // Mapped to 2031, starts in 2032: year 2032 must not bypass the mapping.
      mocks.resolve.mockResolvedValue({ status: "event", event: { ...event, startDate: "2032-01-02" } });
      expect((await nudge({ action: "nudge_interest", eventId: id, year: 2032 })).status).toBe(200);
      nudged({ eventId: id, year: 2031 });
    });

    it("nudges a mapped, undated event sent by eventId alone", async () => {
      mocks.resolve.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
      expect((await nudge({ action: "nudge_interest", eventId: id })).status).toBe(200);
      nudged({ eventId: id, year: 2031 });
    });

    it("is 400 for an undated event with no mapping and no year", async () => {
      mocks.resolve.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
      mocks.campYear.mockResolvedValue(null);
      expect((await nudge({ action: "nudge_interest", eventId: id })).status).toBe(400);
      expect(mocks.run).not.toHaveBeenCalled();
    });

    it("nudges the annual rows for a year with no event", async () => {
      mocks.resolve.mockResolvedValue({ status: "annual", year: 2030 });
      expect((await nudge({ action: "nudge_interest", year: 2030 })).status).toBe(200);
      nudged({ eventId: null, year: 2030 });
    });

    it("refuses an archived event with 403 EVENT_READ_ONLY", async () => {
      mocks.resolve.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });
      const response = await nudge({ action: "nudge_interest", eventId: id });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
      expect(mocks.run).not.toHaveBeenCalled();
    });

    it("is 409 EVENT_REQUIRED for a year with several writable events", async () => {
      mocks.resolve.mockResolvedValue({
        status: "event_required",
        year: 2031,
        candidates: [event, { ...event, id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", slug: "spring" }],
      });
      const response = await nudge({ action: "nudge_interest", year: 2031 });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    });

    it("rejects a malformed eventId and unknown fields", async () => {
      expect((await nudge({ action: "nudge_interest", eventId: "nope" })).status).toBe(400);
      expect((await nudge({ action: "nudge_interest", year: 2031, extra: 1 })).status).toBe(400);
      expect(mocks.resolve).not.toHaveBeenCalled();
    });
  });
  it.each([
    ["validation", 400, "VALIDATION"],
    ["conflict", 400, "VALIDATION"],
    ["not_found", 404, "NOT_FOUND"],
  ] as const)("maps a writer %s refusal to %i %s with its message", async (code, status, wire) => {
    const { AdminBikeError } = await import("@playa-os/portal-data/members/admin-bikes");
    mocks.run.mockRejectedValueOnce(new AdminBikeError(code, "The deposit isn't marked paid yet."));
    const response = await request();
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code: wire, error: "The deposit isn't marked paid yet." });
  });
  it("keeps a writer's reason code, such as a checkout in an undated event", async () => {
    const { AdminBikeError } = await import("@playa-os/portal-data/members/admin-bikes");
    mocks.run.mockRejectedValueOnce(
      new AdminBikeError("validation", "Set the event's dates and timezone first.", "EVENT_WINDOW_REQUIRED"),
    );
    const response = await request();
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "EVENT_WINDOW_REQUIRED",
      error: "Set the event's dates and timezone first.",
    });
  });
  it("returns an archived event's refusal as 403 EVENT_READ_ONLY", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    mocks.run.mockRejectedValueOnce(new EventReadOnlyError("event-a"));
    const response = await request();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
  });
});
