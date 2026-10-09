import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const updateMock = vi.fn();
const readMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/portal-data/notifications/push-preferences", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/notifications/push-preferences")>();
  return { ...actual, updateMemberPushPreferences: updateMock, getMemberPushPreferences: readMock };
});
const { memberPushPreferencesRouter: router } = await import("../member-push-preferences");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");

router.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("member push preferences", () => {
  const url = "/members/me/push-preferences";
  const headers = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };
  const prefs = {
    shift_reminders: false,
    event_updates: true,
    camp_announcements: true,
    payment_reminders: true,
    document_requests: true,
  };
  it("pins reads to authenticated member and organization", async () => {
    asMember();
    readMock.mockResolvedValue(prefs);
    const response = await router.request(url, { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(prefs);
    expect(readMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID);
  });
  it("forwards a partial patch without inventing missing flags", async () => {
    asMember();
    updateMock.mockResolvedValue(prefs);
    const response = await router.request(url, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ shift_reminders: false }),
    });
    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { shift_reminders: false });
  });
  it.each([{}, { profileId: SELF_PROFILE_ID }, { shift_reminders: "false" }, { unknown: true }])(
    "rejects malformed patch %j",
    async (body) => {
      expect((await router.request(url, { method: "PATCH", headers, body: JSON.stringify(body) })).status).toBe(400);
      expect(updateMock).not.toHaveBeenCalled();
    },
  );
  it("requires a member credential", async () => {
    expect((await router.request(url, { headers: ORG_KEY_ONLY })).status).toBe(401);
    expect(readMock).not.toHaveBeenCalled();
  });
  it("requires write scope for mutation", async () => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["members:read"], plan: "free" });
    expect(
      (await router.request(url, { method: "PATCH", headers, body: JSON.stringify({ shift_reminders: false }) }))
        .status,
    ).toBe(403);
  });
  it("returns missing member as 404", async () => {
    readMock.mockResolvedValue(null);
    expect((await router.request(url, { headers })).status).toBe(404);
  });
});
