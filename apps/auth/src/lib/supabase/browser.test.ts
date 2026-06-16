// @vitest-environment node

import { createBrowserClient } from "@supabase/ssr";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBrowserSupabaseClient } from "./browser";

vi.mock("@supabase/ssr", () => ({
  createBrowserClient: vi.fn(() => ({ auth: {} })),
}));

describe("createBrowserSupabaseClient", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it("disables URL session detection so the SSO callback owns PKCE exchange", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://playa-os.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-key");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");

    createBrowserSupabaseClient();

    expect(createBrowserClient).toHaveBeenCalledWith("https://playa-os.supabase.co", "publishable-key", {
      cookieOptions: { path: "/", sameSite: "lax", domain: ".playaos.app", secure: true },
      auth: { detectSessionInUrl: false },
    });
  });
});
