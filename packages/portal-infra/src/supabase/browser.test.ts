import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createClientMock = vi.fn(() => ({ instance: Symbol("client") }));

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

describe("createBrowserSupabaseClient", () => {
  beforeEach(() => {
    vi.resetModules();
    createClientMock.mockClear();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the same singleton instance on repeated calls", async () => {
    const { createBrowserSupabaseClient } = await import("./browser");
    const a = createBrowserSupabaseClient();
    const b = createBrowserSupabaseClient();
    expect(a).toBe(b);
    expect(createClientMock).toHaveBeenCalledTimes(1);
  });

  it("creates the client with auth persistence disabled (no competing GoTrueClient)", async () => {
    const { createBrowserSupabaseClient } = await import("./browser");
    createBrowserSupabaseClient();
    expect(createClientMock).toHaveBeenCalledWith(
      "https://project.supabase.co",
      "anon-key",
      expect.objectContaining({
        auth: expect.objectContaining({ persistSession: false, autoRefreshToken: false }),
      }),
    );
  });

  it("throws when env is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    const { createBrowserSupabaseClient } = await import("./browser");
    expect(() => createBrowserSupabaseClient()).toThrow(/must be set/);
  });
});
