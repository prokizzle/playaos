import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const { resolve, refresh } = vi.hoisted(() => ({ resolve: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/playaos/verify", async (original) => ({
  ...(await original<typeof import("./lib/playaos/verify")>()),
  resolveMemberClaims: resolve,
}));
vi.mock("@/lib/playaos/oauth", async (original) => ({
  ...(await original<typeof import("./lib/playaos/oauth")>()),
  refreshTokens: refresh,
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { middleware } from "./middleware";
import { EVENT_SELECTION_COOKIE, EVENT_SELECTION_HEADER } from "./lib/playaos/event-selection";
import { sessionCookieWrites } from "./lib/playaos/session-codec";

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";
/** How Next.js forwards an overridden request header to server components. */
const FORWARDED = `x-middleware-request-${EVENT_SELECTION_HEADER}`;

beforeEach(() => {
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "brc-cookie-encryption-test-key-material-32chars");
  vi.stubEnv("PLAYAOS_ORG_ID", "brc-org");
  resolve.mockReset().mockResolvedValue({ profileId: "profile-id", orgId: "brc-org", role: "member" });
  refresh.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

async function request(
  path: string,
  options: { eventCookie?: string; headers?: Record<string, string>; expired?: boolean } = {},
) {
  const writes = await sessionCookieWrites(
    {
      accessToken: "old-access",
      refreshToken: "refresh",
      expiresAt: new Date(Date.now() + (options.expired ? -60000 : 3600000)).toISOString(),
    },
    [],
  );
  const cookies = writes.map((c) => `${c.name}=${encodeURIComponent(c.value)}`);
  if (options.eventCookie !== undefined) cookies.push(`${EVENT_SELECTION_COOKIE}=${options.eventCookie}`);
  return new NextRequest(`https://brc.example.test${path}`, {
    headers: { ...options.headers, cookie: cookies.join("; ") },
  });
}

function rememberedCookie(response: Response): string | undefined {
  return response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${EVENT_SELECTION_COOKIE}=`));
}

describe("member shell event selection in the middleware (playa-0i3qp.11.109)", () => {
  it("forwards the link's event without remembering it before any read (#2509 review)", async () => {
    const response = await middleware(await request(`/member?eventId=${EVENT_A}`));

    expect(response.headers.get(FORWARDED)).toBe(`link:${EVENT_A}`);
    // A member page remembers it only after its read succeeds (rememberEventSelection).
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("forwards the link's year with its event", async () => {
    const response = await middleware(await request(`/member?eventId=${EVENT_A}&year=2027`));

    expect(response.headers.get(FORWARDED)).toBe(`link:${EVENT_A}:2027`);
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("forwards a remembered event's year", async () => {
    const response = await middleware(await request("/member", { eventCookie: `${EVENT_A}:2027` }));

    expect(response.headers.get(FORWARDED)).toBe(`cookie:${EVENT_A}:2027`);
  });

  it("forwards the remembered event without rewriting the cookie", async () => {
    const response = await middleware(await request("/member/onboarding", { eventCookie: EVENT_A }));

    expect(response.headers.get(FORWARDED)).toBe(`cookie:${EVENT_A}`);
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("lets the link override the remembered event for this request", async () => {
    const response = await middleware(await request(`/member?eventId=${EVENT_B}`, { eventCookie: EVENT_A }));

    expect(response.headers.get(FORWARDED)).toBe(`link:${EVENT_B}`);
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("forwards the selection on a refreshed session too", async () => {
    refresh.mockResolvedValue({
      accessToken: "new-access",
      refreshToken: "new-refresh",
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    });
    const response = await middleware(await request(`/member?eventId=${EVENT_A}`, { expired: true }));

    expect(response.headers.get(FORWARDED)).toBe(`link:${EVENT_A}`);
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it.each([
    ["a malformed id", "/member?eventId=not-a-uuid"],
    ["a repeated id", `/member?eventId=${EVENT_A}&eventId=${EVENT_B}`],
  ])("marks %s as invalid and remembers nothing", async (_label, path) => {
    const response = await middleware(await request(path, { eventCookie: EVENT_A }));

    expect(response.headers.get(FORWARDED)).toBe("invalid");
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("ignores a malformed remembered event", async () => {
    const response = await middleware(await request("/member", { eventCookie: "nope" }));

    expect(response.headers.get(FORWARDED)).toBeNull();
  });

  it("drops a client-sent selection header", async () => {
    const response = await middleware(
      await request("/member", { headers: { [EVENT_SELECTION_HEADER]: `link:${EVENT_A}` } }),
    );

    expect(response.headers.get(FORWARDED)).toBeNull();
  });

  it("selects no event in the admin tree", async () => {
    resolve.mockResolvedValue({ profileId: "profile-id", orgId: "brc-org", role: "admin" });
    const response = await middleware(
      await request(`/admin?eventId=${EVENT_A}`, { headers: { [EVENT_SELECTION_HEADER]: `link:${EVENT_A}` } }),
    );

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get(FORWARDED)).toBeNull();
    expect(rememberedCookie(response)).toBeUndefined();
  });
});
