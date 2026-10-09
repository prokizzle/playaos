import { beforeEach, describe, expect, it, vi } from "vitest";

const validate = vi.fn();
const operations = vi.hoisted(() => ({
  getAdminWebhooks: vi.fn(),
  rankWebhookCandidates: vi.fn(),
  retryWebhook: vi.fn(),
  matchFailedWebhook: vi.fn(),
  retryFailedWebhooks: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  validateApiKey: validate,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/auth")>()),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/givebutter/webhook-admin", () => ({
  ...operations,
  WebhookAdminError: class extends Error {},
}));
const { webhookAdminRouter } = await import("../webhook-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
webhookAdminRouter.onError(errorHandler);
const ORG = "11111111-1111-4111-8111-111111111111";
const LOG = "33333333-3333-4333-8333-333333333333";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validate.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["audit:read", "dues:write"], plan: "free" });
  operations.getAdminWebhooks.mockResolvedValue({ logs: [], queueStatus: [] });
  operations.retryWebhook.mockResolvedValue({ queued: true });
  operations.matchFailedWebhook.mockResolvedValue({ queued: true });
});
describe("webhook administration parity", () => {
  it("reads only the verified admin's organization", async () => {
    const response = await webhookAdminRouter.request("/admin/webhooks", { headers });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(operations.getAdminWebhooks).toHaveBeenCalledWith(ORG);
  });
  it("rejects members and absent member credentials", async () => {
    asMember();
    expect((await webhookAdminRouter.request("/admin/webhooks", { headers })).status).toBe(403);
    expect(
      (await webhookAdminRouter.request("/admin/webhooks", { headers: { Authorization: headers.Authorization } }))
        .status,
    ).toBe(401);
    expect(operations.getAdminWebhooks).not.toHaveBeenCalled();
  });
  it("binds retry and match actor to the verified member", async () => {
    const retry = await webhookAdminRouter.request(`/admin/webhooks/${LOG}/retry`, { method: "POST", headers });
    expect(retry.status).toBe(200);
    expect(operations.retryWebhook).toHaveBeenCalledWith(ORG, LOG, SELF_PROFILE_ID);
    const match = await webhookAdminRouter.request(`/admin/webhooks/${LOG}/match`, {
      method: "POST",
      headers,
      body: JSON.stringify({ kind: "email", email: "sam@example.com" }),
    });
    expect(match.status).toBe(200);
    expect(operations.matchFailedWebhook).toHaveBeenCalledWith(ORG, LOG, SELF_PROFILE_ID, {
      kind: "email",
      email: "sam@example.com",
    });
  });
  it("validates match identity before domain writes", async () => {
    const response = await webhookAdminRouter.request(`/admin/webhooks/${LOG}/match`, {
      method: "POST",
      headers,
      body: JSON.stringify({ kind: "candidate", profileId: "invalid" }),
    });
    expect(response.status).toBe(400);
    expect(operations.matchFailedWebhook).not.toHaveBeenCalled();
  });
});
