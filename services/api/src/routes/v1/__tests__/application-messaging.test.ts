import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ key: vi.fn(), activity: vi.fn(), send: vi.fn() }));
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
vi.mock("@playa-os/portal-data/applications/messaging", () => ({
  getApplicationActivityForOrg: mocks.activity,
  sendApplicationMessageForOrg: mocks.send,
  ApplicationMessagingError: class extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));

const { applicationMessagingRouter } = await import("../application-messaging");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asInactiveAdmin, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
const { ApplicationMessagingError } = await import("@playa-os/portal-data/applications/messaging");
applicationMessagingRouter.onError(errorHandler);
const ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const base = `/admin/applications/${ID}`;
const key = { Authorization: "Bearer pk_live_test" };
const headers = { ...key, ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  mocks.key.mockResolvedValue({
    orgId: "org-a",
    keyId: "key-a",
    scopes: ["applications:read", "applications:write"],
  });
  mocks.activity.mockResolvedValue([{ id: "event", type: "audit", timestamp: "2026-01-01T00:00:00Z" }]);
  mocks.send.mockResolvedValue({ success: true });
});

describe("application activity and messages authorization", () => {
  it("rejects org-key-only requests", async () => {
    expect((await applicationMessagingRouter.request(`${base}/activity`, { headers: key })).status).toBe(401);
    expect(mocks.activity).not.toHaveBeenCalled();
  });
  it.each([asMember, asInactiveAdmin])("rejects members or inactive admins", async (setActor) => {
    setActor();
    expect((await applicationMessagingRouter.request(`${base}/activity`, { headers })).status).toBe(403);
    expect(
      (
        await applicationMessagingRouter.request(`${base}/messages`, {
          method: "POST",
          headers,
          body: JSON.stringify({ subject: "Hi", body: "Hello" }),
        })
      ).status,
    ).toBe(403);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("requires the respective API scope", async () => {
    mocks.key.mockResolvedValue({ orgId: "org-a", keyId: "key-a", scopes: ["applications:read"] });
    expect(
      (
        await applicationMessagingRouter.request(`${base}/messages`, {
          method: "POST",
          headers,
          body: JSON.stringify({ subject: "Hi", body: "Hello" }),
        })
      ).status,
    ).toBe(403);
  });
  it("passes the verified organization to the combined activity read", async () => {
    const response = await applicationMessagingRouter.request(`${base}/activity`, { headers });
    expect(response.status).toBe(200);
    expect(mocks.activity).toHaveBeenCalledWith("org-a", ID);
    expect(await response.json()).toEqual({
      data: [{ id: "event", type: "audit", timestamp: "2026-01-01T00:00:00Z" }],
    });
  });
  it("uses the verified actor for email and history writes", async () => {
    const response = await applicationMessagingRouter.request(`${base}/messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ subject: "Hi", body: "Hello" }),
    });
    expect(response.status).toBe(200);
    expect(mocks.send).toHaveBeenCalledWith({
      orgId: "org-a",
      applicationId: ID,
      actorProfileId: SELF_PROFILE_ID,
      subject: "Hi",
      body: "Hello",
    });
  });
  it("rejects blank content and caller-controlled identity", async () => {
    for (const body of [
      { subject: " ", body: "Hi" },
      { subject: "Hi", body: "Hello", actorProfileId: "spoofed" },
    ]) {
      const response = await applicationMessagingRouter.request(`${base}/messages`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(400);
    }
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("refuses a send for an archived event with 403 EVENT_READ_ONLY (ADR-132, playa-0i3qp.11.2.59)", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    mocks.send.mockRejectedValue(new EventReadOnlyError("event-a"));
    const response = await applicationMessagingRouter.request(`${base}/messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ subject: "Hi", body: "Hello" }),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(expect.objectContaining({ code: "EVENT_READ_ONLY" }));
  });
  it("preserves the not-found error without leaking other-org application data", async () => {
    mocks.activity.mockRejectedValue(new ApplicationMessagingError("not_found", "Application not found"));
    const response = await applicationMessagingRouter.request(`${base}/activity`, { headers });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(expect.objectContaining({ error: "Application not found" }));
  });
});
