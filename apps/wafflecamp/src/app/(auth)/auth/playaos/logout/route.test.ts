// @vitest-environment node
import { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { backend, revokeSession } = vi.hoisted(() => ({ backend: { value: "playaos" }, revokeSession: vi.fn() }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/playaos/oauth/token-endpoint", () => ({ revokeSession }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

import { SESSION_COOKIE_NAME, sessionCookieWrites } from "@/lib/playaos/oauth/session-cookie";

import { POST } from "./route";

function logout(cookie?: string) {
  return POST(
    new NextRequest("https://wafflecamp.com/auth/playaos/logout", {
      method: "POST",
      headers: cookie ? { cookie } : {},
    }),
  );
}

beforeEach(() => {
  backend.value = "playaos";
  revokeSession.mockReset();
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "k".repeat(32));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /auth/playaos/logout", () => {
  it("is not served under the legacy backend", async () => {
    backend.value = "legacy";

    expect((await logout()).status).toBe(404);
  });

  it("ends the PlayaOS session, clears the cookie and goes home", async () => {
    revokeSession.mockResolvedValue(true);
    const [write] = sessionCookieWrites({ accessToken: "at", refreshToken: "rt", expiresAt: 1_900_000_000 }, []);

    const response = await logout(`${SESSION_COOKIE_NAME}=${write?.value}`);

    expect(revokeSession).toHaveBeenCalledWith("at");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://wafflecamp.com/");
    expect(response.cookies.get(SESSION_COOKIE_NAME)).toMatchObject({ value: "", maxAge: 0, path: "/" });
  });

  it("clears the cookie even when the PlayaOS call fails", async () => {
    revokeSession.mockResolvedValue(false);
    const [write] = sessionCookieWrites({ accessToken: "at", refreshToken: "rt", expiresAt: 1_900_000_000 }, []);

    const response = await logout(`${SESSION_COOKIE_NAME}=${write?.value}`);

    expect(response.cookies.get(SESSION_COOKIE_NAME)?.maxAge).toBe(0);
  });

  it("skips the PlayaOS call without a session", async () => {
    const response = await logout();

    expect(revokeSession).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://wafflecamp.com/");
  });
});
