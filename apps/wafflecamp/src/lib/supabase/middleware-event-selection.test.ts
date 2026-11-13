// @vitest-environment node
import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn(() => ({ auth: { getSession } })) }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/proxy-member", () => ({ getProxyMember: vi.fn() }));

import { EVENT_SELECTION_COOKIE, EVENT_SELECTION_HEADER } from "@/lib/playaos/event-selection";
import { SESSION_COOKIE_NAME, sessionCookieWrites } from "@/lib/playaos/oauth/session-cookie";

import { updateSession } from "./middleware";

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";
/** How Next.js forwards an overridden request header to server components. */
const FORWARDED = `x-middleware-request-${EVENT_SELECTION_HEADER}`;

function jwt(claims: Record<string, unknown>): string {
  return `${btoa(JSON.stringify({ alg: "HS256" }))}.${btoa(JSON.stringify(claims))}.sig`;
}

function memberRequest(path: string, options: { eventCookie?: string; headers?: Record<string, string> } = {}) {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const token = jwt({ sub: "user-123", profile_role: "member" });
  const [write] = sessionCookieWrites({ accessToken: token, refreshToken: "rt-1", expiresAt }, []);
  const cookies = [`${SESSION_COOKIE_NAME}=${write?.value ?? ""}`];
  if (options.eventCookie !== undefined) cookies.push(`${EVENT_SELECTION_COOKIE}=${options.eventCookie}`);
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    headers: { ...options.headers, cookie: cookies.join("; ") },
  });
}

function rememberedCookie(response: Response): string | undefined {
  return response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${EVENT_SELECTION_COOKIE}=`));
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "anon";
  process.env.PLAYAOS_SESSION_SECRET = "s".repeat(32);
});

describe("member shell event selection in the proxy (playa-0i3qp.11.109)", () => {
  it("forwards the link's event without remembering it before any read (#2509 review)", async () => {
    const response = await updateSession(memberRequest(`/member/dashboard?eventId=${EVENT_A}`));

    expect(response.headers.get(FORWARDED)).toBe(`link:${EVENT_A}`);
    // The shell remembers it only after its read succeeds (rememberEventSelection).
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("forwards the link's year with its event", async () => {
    const response = await updateSession(memberRequest(`/member/bike-interest?eventId=${EVENT_A}&year=2027`));

    expect(response.headers.get(FORWARDED)).toBe(`link:${EVENT_A}:2027`);
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("forwards a remembered event's year", async () => {
    const response = await updateSession(memberRequest("/member/shifts", { eventCookie: `${EVENT_A}:2027` }));

    expect(response.headers.get(FORWARDED)).toBe(`cookie:${EVENT_A}:2027`);
  });

  it("forwards the remembered event when the link names none, without rewriting the cookie", async () => {
    const response = await updateSession(memberRequest("/member/shifts", { eventCookie: EVENT_A }));

    expect(response.headers.get(FORWARDED)).toBe(`cookie:${EVENT_A}`);
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("lets the link override the remembered event for this request", async () => {
    const response = await updateSession(memberRequest(`/member/shifts?eventId=${EVENT_B}`, { eventCookie: EVENT_A }));

    expect(response.headers.get(FORWARDED)).toBe(`link:${EVENT_B}`);
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it.each([
    ["a malformed id", "/member/dashboard?eventId=not-a-uuid"],
    ["a repeated id", `/member/dashboard?eventId=${EVENT_A}&eventId=${EVENT_B}`],
  ])("marks %s as invalid and remembers nothing", async (_label, path) => {
    const response = await updateSession(memberRequest(path, { eventCookie: EVENT_A }));

    expect(response.headers.get(FORWARDED)).toBe("invalid");
    expect(rememberedCookie(response)).toBeUndefined();
  });

  it("ignores a malformed remembered event", async () => {
    const response = await updateSession(memberRequest("/member/dashboard", { eventCookie: "nope" }));

    expect(response.headers.get(FORWARDED)).toBeNull();
  });

  it("drops a client-sent selection header", async () => {
    const response = await updateSession(
      memberRequest("/member/dashboard", { headers: { [EVENT_SELECTION_HEADER]: `link:${EVENT_A}` } }),
    );

    expect(response.headers.get(FORWARDED)).toBeNull();
  });

  it("selects no event outside the member shell", async () => {
    const response = await updateSession(memberRequest(`/admin/dashboard?eventId=${EVENT_A}`));

    expect(response.headers.get(FORWARDED)).toBeNull();
    expect(rememberedCookie(response)).toBeUndefined();
  });
});
