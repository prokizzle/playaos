import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ key: vi.fn(), run: vi.fn(), activeYear: vi.fn() }));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.activeYear }));
vi.mock("@playa-os/db", async () => ({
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
    plan: "free",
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
    mocks.key.mockResolvedValue({ orgId: "org-a", keyId: "key-a", scopes: ["members:read"], plan: "free" });
    expect((await request()).status).toBe(403);
  });
  it("rejects arbitrary actor fields", async () => {
    expect((await request({ ...body, actorId: id } as typeof body)).status).toBe(400);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("separately requires email scope for notification operations", async () => {
    mocks.key.mockResolvedValue({ orgId: "org-a", keyId: "key-a", scopes: ["members:write"], plan: "free" });
    const response = await adminBikesRouter.request("/admin/bikes/operations", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "nudge_interest" }),
    });
    expect(response.status).toBe(403);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("nudges for the configured camp year, and 400s without one (ADR-132)", async () => {
    mocks.key.mockResolvedValue({
      orgId: "org-a",
      keyId: "key-a",
      scopes: ["members:write", "emails:write"],
      plan: "free",
    });
    mocks.run.mockResolvedValue({ success: true, sent: 0, failed: 0 });
    const nudge = () =>
      adminBikesRouter.request("/admin/bikes/operations", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "nudge_interest" }),
      });
    mocks.activeYear.mockResolvedValueOnce({ year: 2031 });
    expect((await nudge()).status).toBe(200);
    expect(mocks.run).toHaveBeenCalledWith("org-a", expect.any(String), { action: "nudge_interest", year: 2031 });
    mocks.run.mockClear();
    mocks.activeYear.mockResolvedValueOnce(null);
    expect((await nudge()).status).toBe(400);
    expect(mocks.run).not.toHaveBeenCalled();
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
