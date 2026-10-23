// @vitest-environment node
import { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({ value: "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

import { codeChallengeS256 } from "@/lib/playaos/oauth/pkce";
import { openTransaction, TRANSACTION_COOKIE_NAME } from "@/lib/playaos/oauth/session-cookie";

import { GET } from "./route";

function start(query = "") {
  return GET(new NextRequest(`https://wafflecamp.com/auth/playaos/start${query}`));
}

beforeEach(() => {
  backend.value = "playaos";
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL", "https://auth.playaos.test");
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID", "client-1");
  vi.stubEnv("PLAYAOS_CLIENT_SECRET", "secret-1");
  vi.stubEnv("PLAYAOS_OAUTH_REDIRECT_URI", "https://wafflecamp.com/auth/playaos/callback");
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "k".repeat(32));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /auth/playaos/start", () => {
  it("is not served under the legacy backend", async () => {
    backend.value = "legacy";

    expect((await start()).status).toBe(404);
  });

  it("redirects to the PlayaOS authorize endpoint with PKCE S256 and state", async () => {
    const response = await start("?next=/member/dashboard");

    const location = new URL(response.headers.get("location") ?? "");
    expect(`${location.origin}${location.pathname}`).toBe("https://auth.playaos.test/oauth/authorize");
    expect(Object.fromEntries(location.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "client-1",
      redirect_uri: "https://wafflecamp.com/auth/playaos/callback",
      scope: "openid profile email",
      code_challenge_method: "S256",
    });

    const cookie = response.cookies.get(TRANSACTION_COOKIE_NAME);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/auth/playaos", maxAge: 600 });
    const tx = openTransaction(cookie?.value);
    expect(tx?.state).toBe(location.searchParams.get("state"));
    expect(location.searchParams.get("code_challenge")).toBe(codeChallengeS256(tx?.codeVerifier ?? ""));
    expect(tx?.next).toBe("/member/dashboard");
    // The verifier never leaves the server.
    expect(location.toString()).not.toContain(tx?.codeVerifier ?? "-");
  });

  it("drops a cross-origin next", async () => {
    const response = await start(`?next=${encodeURIComponent("/\\evil.example")}`);

    expect(openTransaction(response.cookies.get(TRANSACTION_COOKIE_NAME)?.value)?.next).toBeNull();
  });

  it("sends the user to login when the OAuth env is missing", async () => {
    vi.stubEnv("PLAYAOS_CLIENT_SECRET", "");

    const response = await start();

    expect(response.headers.get("location")).toBe("https://wafflecamp.com/login?error=auth_failed");
    expect(response.cookies.get(TRANSACTION_COOKIE_NAME)).toBeUndefined();
  });
});
