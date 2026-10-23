import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { store, resolve, withMember } = vi.hoisted(() => ({
  store: { getAll: vi.fn(), set: vi.fn() },
  resolve: vi.fn(),
  withMember: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: async () => store }));
vi.mock("./verify", async (original) => ({
  ...(await original<typeof import("./verify")>()),
  resolveMemberClaims: resolve,
}));
vi.mock("./client", () => ({ playaos: { withMember } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { getSession, getMemberSession } from "./session";
import { sessionCookieWrites } from "./session-codec";
beforeEach(() => {
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "brc-encryption-key-for-test-over-32-characters");
  vi.stubEnv("PLAYAOS_ORG_ID", "brc-org");
  store.set.mockClear();
  resolve.mockReset().mockResolvedValue({ profileId: "profile", orgId: "brc-org", role: "member" });
  withMember.mockReset().mockImplementation((token) => ({ token }));
});
afterEach(() => vi.unstubAllEnvs());
async function login(token: string, expired = false) {
  store.getAll.mockResolvedValue([]);
  store.getAll.mockReturnValue(
    await sessionCookieWrites(
      { accessToken: token, expiresAt: new Date(Date.now() + (expired ? -60000 : 60000)).toISOString() },
      [],
    ),
  );
}
it("creates independent member clients without changing another request", async () => {
  await login("token-a");
  const a = await getMemberSession();
  await login("token-b");
  const b = await getMemberSession();
  expect(a?.client).toEqual({ token: "token-a" });
  expect(b?.client).toEqual({ token: "token-b" });
  expect(a?.claims.profileId).toBe("profile");
});
it("checks admin permission again in server components/actions", async () => {
  await login("member-token");
  expect(await getSession()).toBeNull();
});
it("refuses expired sessions without relying on middleware", async () => {
  await login("expired", true);
  expect(await getMemberSession()).toBeNull();
  expect(resolve).not.toHaveBeenCalled();
});

it("propagates a retryable identity outage without clearing the saved session", async () => {
  const { IdentityUnavailableError } = await import("./verify");
  await login("valid-token");
  resolve.mockRejectedValue(new IdentityUnavailableError(new TypeError("fetch failed")));
  await expect(getMemberSession()).rejects.toMatchObject({ status: 503, retryAfter: 5 });
  expect(store.set).not.toHaveBeenCalled();
});
it("treats a rejected token as unauthenticated", async () => {
  await login("revoked-token");
  resolve.mockRejectedValue(Object.assign(new Error("Unauthorized"), { status: 401 }));
  expect(await getMemberSession()).toBeNull();
});

it("keeps the guard expiry strict while allowing an explicit middleware refresh margin", async () => {
  const { isSessionExpired } = await import("./session");
  const session = { accessToken: "valid", expiresAt: new Date(Date.now() + 30000).toISOString() };
  expect(isSessionExpired(session)).toBe(false);
  expect(isSessionExpired(session, 60000)).toBe(true);
  await login("valid-token");
  expect(await getMemberSession()).not.toBeNull();
});
