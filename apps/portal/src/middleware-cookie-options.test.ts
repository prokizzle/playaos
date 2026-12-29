import { NextRequest } from "next/server";

import { afterAll, describe, expect, it, vi } from "vitest";

// playa-ki1j9: the portal middleware refreshes the shared `.playaos.app` auth cookies, so it must
// write them with the same options as apps/auth (Secure on real HTTPS hosts, no port in domain).

const { captured } = vi.hoisted(() => ({ captured: [] as Array<Record<string, unknown> | undefined> }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn((_url: string, _key: string, options: { cookieOptions?: Record<string, unknown> }) => {
    captured.push(options.cookieOptions);
    return {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    };
  }),
}));

vi.mock("@playa-os/auth/supabase", () => ({
  extractBearerToken: () => null,
  looksLikeSupabaseJwt: () => false,
  verifySupabaseJwt: vi.fn(),
  supabaseClaimsToOrgContext: vi.fn(),
}));

vi.stubEnv("NODE_ENV", "production");
vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

const { default: middleware } = await import("./middleware");

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("portal middleware Supabase cookie options", () => {
  it("writes the shared session cookies Secure on the parent domain in production", async () => {
    const host = "my-camp.playaos.app";
    await middleware(
      new NextRequest(`https://${host}/member`, {
        headers: { host, accept: "text/html", "sec-fetch-dest": "document" },
      }),
    );
    expect(captured.length).toBeGreaterThan(0);
    expect(captured.at(-1)).toMatchObject({ domain: ".playaos.app", secure: true, path: "/", sameSite: "lax" });
  });
});
