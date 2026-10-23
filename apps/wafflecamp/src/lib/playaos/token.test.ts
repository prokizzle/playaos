import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { getMemberToken } from "./token";

const { backend, cookieJar } = vi.hoisted(() => ({
  backend: { value: "legacy" },
  cookieJar: { entries: [] as { name: string; value: string }[] },
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("./flag", () => ({ globalBackend: () => backend.value }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => cookieJar.entries })) }));
vi.mock("./oauth/session-cookie", () => ({
  readSessionCookie: (entries: { name: string; value: string }[]) =>
    entries.length > 0 ? (JSON.parse(entries[0]?.value ?? "null") as unknown) : null,
}));

const mockedCreateClient = vi.mocked(createClient);

function mockSupabase({
  user,
  error = null,
  accessToken,
}: {
  user: { id: string } | null;
  error?: unknown;
  accessToken?: string;
}) {
  mockedCreateClient.mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user }, error }),
      getSession: vi.fn().mockResolvedValue({ data: { session: accessToken ? { access_token: accessToken } : null } }),
    },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  backend.value = "legacy";
  cookieJar.entries = [];
});

describe("getMemberToken", () => {
  it("returns the session access token when authenticated", async () => {
    mockSupabase({ user: { id: "u1" }, accessToken: "jwt-123" });
    await expect(getMemberToken()).resolves.toBe("jwt-123");
  });

  it("returns null when there is no user", async () => {
    mockSupabase({ user: null });
    await expect(getMemberToken()).resolves.toBeNull();
  });

  it("returns null when getUser errors", async () => {
    mockSupabase({ user: { id: "u1" }, error: new Error("bad"), accessToken: "jwt-123" });
    await expect(getMemberToken()).resolves.toBeNull();
  });

  it("returns null when the session has no token", async () => {
    mockSupabase({ user: { id: "u1" } });
    await expect(getMemberToken()).resolves.toBeNull();
  });
});

describe("getMemberToken under PLAYAOS_BACKEND=playaos", () => {
  const future = () => Math.floor(Date.now() / 1000) + 600;

  function withSession(session: unknown) {
    cookieJar.entries = [{ name: "playaos_session", value: JSON.stringify(session) }];
  }

  beforeEach(() => {
    backend.value = "playaos";
  });

  it("returns the PlayaOS access token from the session cookie without touching legacy Supabase", async () => {
    withSession({ accessToken: "playaos-at", refreshToken: "rt", expiresAt: future() });

    await expect(getMemberToken()).resolves.toBe("playaos-at");
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });

  it("returns null without a session cookie", async () => {
    await expect(getMemberToken()).resolves.toBeNull();
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });

  it("returns null for an expired access token rather than refreshing", async () => {
    withSession({ accessToken: "playaos-at", refreshToken: "rt", expiresAt: Math.floor(Date.now() / 1000) - 1 });

    await expect(getMemberToken()).resolves.toBeNull();
  });
});
