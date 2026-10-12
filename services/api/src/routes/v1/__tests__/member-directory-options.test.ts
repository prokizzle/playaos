import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ key: vi.fn(), options: vi.fn() }));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth")),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/members/directory-options", () => ({
  getMemberDirectoryOptions: m.options,
  MissingDirectoryCampYearError: class extends Error {},
}));
const { memberDirectoryOptionsRouter: router } = await import("../member-directory-options");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID, getMemberProfileForSupabaseUserMock } = await import(
  "./member-token-helpers"
);
router.onError(errorHandler);
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER };
beforeEach(() => {
  vi.clearAllMocks();
  m.options.mockReset();
  asMember();
  m.key.mockResolvedValue({ orgId: "org", scopes: ["members:read"], keyId: "key", plan: "free" });
  m.options.mockResolvedValue({
    year: 2030,
    myShelterId: null,
    shiftTypes: [{ id: "type", name: "Build", secret: "private" }],
  });
});
it("rejects a camp API key alone", async () => {
  expect(
    (await router.request("/members/me/directory-options", { headers: { Authorization: headers.Authorization } }))
      .status,
  ).toBe(401);
  expect(m.options).not.toHaveBeenCalled();
});
it.each(["member", "admin"] as const)("pins %s to self and strips nonpublic fields", async (role) => {
  asMember(role);
  const result = await router.request("/members/me/directory-options?year=1999&profileId=other&orgId=other", {
    headers,
  });
  expect(result.status).toBe(200);
  expect(m.options).toHaveBeenCalledWith({ orgId: "org", profileId: SELF_PROFILE_ID });
  expect(await result.json()).toEqual({ year: 2030, myShelterId: null, shiftTypes: [{ id: "type", name: "Build" }] });
});
it("rejects an account without a profile in the API key camp", async () => {
  getMemberProfileForSupabaseUserMock.mockResolvedValue(null);
  expect((await router.request("/members/me/directory-options", { headers })).status).toBe(403);
  expect(getMemberProfileForSupabaseUserMock).toHaveBeenCalledWith(expect.any(String), "org");
  expect(m.options).not.toHaveBeenCalled();
});
it("requires members read scope", async () => {
  m.key.mockResolvedValue({ orgId: "org", scopes: ["shifts:read"], keyId: "key", plan: "free" });
  expect((await router.request("/members/me/directory-options", { headers })).status).toBe(403);
  expect(m.options).not.toHaveBeenCalled();
});
it("reports missing active camp year without guessing a year", async () => {
  const { MissingDirectoryCampYearError } = await import("@playa-os/portal-data/members/directory-options");
  m.options.mockRejectedValue(new MissingDirectoryCampYearError("No active camp year configured"));
  expect((await router.request("/members/me/directory-options", { headers })).status).toBe(409);
});
it("does not turn domain failures into empty successful choices", async () => {
  m.options.mockRejectedValue(new Error("database unavailable"));
  expect((await router.request("/members/me/directory-options", { headers })).status).toBe(500);
});
