import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({
  createClient: vi.fn(() => ({ auth: { persistSession: false } })),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient,
}));

describe("createServerSupabaseClient", () => {
  beforeEach(() => {
    createClient.mockClear();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://sup.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("creates client with service role and no session persistence", async () => {
    const { createServerSupabaseClient } = await import("./server");
    const client = createServerSupabaseClient();
    expect(createClient).toHaveBeenCalledWith("https://sup.test", "service-key", {
      auth: { persistSession: false },
    });
    expect(client).toEqual({ auth: { persistSession: false } });
  });

  it("throws when NEXT_PUBLIC_SUPABASE_URL is missing", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const { createServerSupabaseClient } = await import("./server");
    expect(() => createServerSupabaseClient()).toThrow(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY must be set",
    );
  });

  it("throws when SUPABASE_SERVICE_ROLE_KEY is missing", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const { createServerSupabaseClient } = await import("./server");
    expect(() => createServerSupabaseClient()).toThrow(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY must be set",
    );
  });

  it("prefers the current secret key over the legacy service role key", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "current-secret");
    const { createServerSupabaseClient } = await import("./server");
    createServerSupabaseClient();
    expect(createClient).toHaveBeenCalledWith("https://sup.test", "current-secret", {
      auth: { persistSession: false },
    });
  });
});
