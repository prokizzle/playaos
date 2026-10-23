import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock dependencies before importing the module under test
vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(),
}));

vi.mock("./env", () => ({
  getSupabaseUrl: vi.fn(),
  getSupabasePublishableKey: vi.fn(),
  getSupabaseServiceRoleKey: vi.fn(),
}));

import { cookies } from "next/headers";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

import { getSupabasePublishableKey, getSupabaseServiceRoleKey, getSupabaseUrl } from "./env";

// ---------------------------------------------------------------------------
// Environment helpers
// ---------------------------------------------------------------------------

const VALID_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "eyJ.service.role",
};

beforeEach(() => {
  for (const [k, v] of Object.entries(VALID_ENV)) {
    process.env[k] = v;
  }
  vi.mocked(getSupabasePublishableKey).mockReturnValue("anon-key-123");
  vi.mocked(getSupabaseUrl).mockReturnValue("https://project.supabase.co");
  vi.mocked(getSupabaseServiceRoleKey).mockReturnValue("eyJ.service.role");
  vi.mocked(createServerClient).mockReturnValue({ supabase: "server-client" } as unknown as ReturnType<
    typeof createServerClient
  >);
  vi.mocked(createClient).mockReturnValue({ supabase: "service-client" } as unknown as ReturnType<typeof createClient>);
});

afterEach(() => {
  for (const key of Object.keys(VALID_ENV)) {
    delete process.env[key];
  }
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// customFetch (URL rewriting when SUPABASE_URL ≠ NEXT_PUBLIC_SUPABASE_URL)
// ---------------------------------------------------------------------------
//
// The module computes `customFetch` at import time based on whether the two
// URLs differ. We use vi.resetModules() + dynamic import to get a fresh module.

describe("customFetch URL rewriting", () => {
  const PUBLIC_URL = "https://public.supabase.co";
  const INTERNAL_URL = "http://kong:8000";

  beforeEach(() => {
    vi.resetModules();
    process.env.NEXT_PUBLIC_SUPABASE_URL = PUBLIC_URL;
    process.env.SUPABASE_URL = INTERNAL_URL;
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    vi.clearAllMocks();
    vi.resetModules(); // Flush module cache so subsequent tests start fresh
  });

  async function captureCustomFetch(): Promise<typeof globalThis.fetch | undefined> {
    let capturedFetch: typeof globalThis.fetch | undefined;
    vi.mocked(createServerClient).mockImplementation((_url, _key, options: Record<string, unknown> = {}) => {
      capturedFetch = (options.global as { fetch?: typeof globalThis.fetch } | undefined)?.fetch;
      return { supabase: "server-client" } as unknown as ReturnType<typeof createServerClient>;
    });
    const mockCookieStore = { getAll: vi.fn().mockReturnValue([]), set: vi.fn() };
    vi.mocked(cookies).mockResolvedValue(mockCookieStore as unknown as Awaited<ReturnType<typeof cookies>>);
    vi.mocked(getSupabasePublishableKey).mockReturnValue("anon-key");
    vi.mocked(getSupabaseUrl).mockReturnValue(INTERNAL_URL);

    const { createClient: createClientFn } = await import("./server");
    await createClientFn();
    return capturedFetch;
  }

  it("rewrites string URL input from public to internal URL", async () => {
    const customFetch = await captureCustomFetch();
    expect(customFetch).toBeDefined();

    const mockFetch = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal("fetch", mockFetch);

    await customFetch?.(`${PUBLIC_URL}/rest/v1/profiles`, {});
    expect(mockFetch).toHaveBeenCalledWith(
      `${INTERNAL_URL}/rest/v1/profiles`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    vi.unstubAllGlobals();
  });

  it("rewrites URL object input from public to internal URL", async () => {
    const customFetch = await captureCustomFetch();
    expect(customFetch).toBeDefined();

    const mockFetch = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal("fetch", mockFetch);

    const urlObj = new URL(`${PUBLIC_URL}/rest/v1/profiles`);
    await customFetch?.(urlObj, {});
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining(`${INTERNAL_URL}/rest/v1/profiles`),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    vi.unstubAllGlobals();
  });

  it("rewrites Request object URL from public to internal URL", async () => {
    const customFetch = await captureCustomFetch();
    expect(customFetch).toBeDefined();

    const mockFetch = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal("fetch", mockFetch);

    const req = new Request(`${PUBLIC_URL}/rest/v1/profiles`, { method: "GET" });
    await customFetch?.(req, {});
    expect(mockFetch).toHaveBeenCalledWith(
      expect.objectContaining({ url: `${INTERNAL_URL}/rest/v1/profiles` }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    vi.unstubAllGlobals();
  });
});

// ---------------------------------------------------------------------------
// createClient (cookie-based)
// ---------------------------------------------------------------------------

describe("createClient (server)", () => {
  it("creates a server client with cookie handlers", async () => {
    const mockCookieStore = {
      getAll: vi.fn().mockReturnValue([{ name: "sb-auth", value: "token" }]),
      set: vi.fn(),
    };
    vi.mocked(cookies).mockResolvedValue(mockCookieStore as unknown as Awaited<ReturnType<typeof cookies>>);

    const { createClient: createClientFn } = await import("./server");
    const client = await createClientFn();

    expect(createServerClient).toHaveBeenCalledWith(
      expect.stringContaining("supabase"),
      "anon-key-123",
      expect.objectContaining({
        global: { fetch: expect.any(Function) },
        cookies: expect.objectContaining({
          getAll: expect.any(Function),
          setAll: expect.any(Function),
        }),
      }),
    );
    expect(client).toBeDefined();
  });

  it("getAll returns cookies from the store", async () => {
    const mockCookies = [{ name: "sb-auth", value: "token-abc" }];
    const mockCookieStore = {
      getAll: vi.fn().mockReturnValue(mockCookies),
      set: vi.fn(),
    };
    vi.mocked(cookies).mockResolvedValue(mockCookieStore as unknown as Awaited<ReturnType<typeof cookies>>);

    let capturedCookieConfig: { getAll?: () => unknown; setAll?: (c: unknown[]) => void } = {};
    vi.mocked(createServerClient).mockImplementation(
      (_url, _key, options: { cookies?: typeof capturedCookieConfig }) => {
        capturedCookieConfig = options.cookies ?? {};
        return { client: true } as unknown as ReturnType<typeof createServerClient>;
      },
    );

    const { createClient: createClientFn } = await import("./server");
    await createClientFn();

    expect(capturedCookieConfig.getAll?.()).toEqual(mockCookies);
  });

  it("setAll silently ignores errors (called from Server Component)", async () => {
    const mockCookieStore = {
      getAll: vi.fn().mockReturnValue([]),
      set: vi.fn().mockImplementation(() => {
        throw new Error("Cannot set cookies from Server Component");
      }),
    };
    vi.mocked(cookies).mockResolvedValue(mockCookieStore as unknown as Awaited<ReturnType<typeof cookies>>);

    let capturedCookieConfig: { setAll?: (c: unknown[]) => void } = {};
    vi.mocked(createServerClient).mockImplementation(
      (_url, _key, options: { cookies?: typeof capturedCookieConfig }) => {
        capturedCookieConfig = options.cookies ?? {};
        return {} as ReturnType<typeof createServerClient>;
      },
    );

    const { createClient: createClientFn } = await import("./server");
    await createClientFn();

    // Should not throw
    expect(() => capturedCookieConfig.setAll?.([{ name: "test", value: "val", options: {} }])).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// createServiceClient
// ---------------------------------------------------------------------------

describe("createServiceClient", () => {
  it("creates a service client with service role key", async () => {
    const { createServiceClient } = await import("./server");
    const client = createServiceClient();

    expect(createClient).toHaveBeenCalledWith("https://project.supabase.co", "eyJ.service.role");
    expect(client).toBeDefined();
  });

  it("adds a timeout-bounded fetch only when timeoutMs is given", async () => {
    const { createServiceClient } = await import("./server");
    createServiceClient({ timeoutMs: 5_000 });

    expect(createClient).toHaveBeenCalledWith("https://project.supabase.co", "eyJ.service.role", {
      global: { fetch: expect.any(Function) },
    });
  });

  it("throws when SUPABASE_URL is missing", async () => {
    vi.mocked(getSupabaseUrl).mockReturnValue("");

    const { createServiceClient } = await import("./server");
    expect(() => createServiceClient()).toThrow("SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL is required");
  });

  it("throws when service role key is missing", async () => {
    vi.mocked(getSupabaseServiceRoleKey).mockReturnValue(undefined);

    const { createServiceClient } = await import("./server");
    expect(() => createServiceClient()).toThrow("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required");
  });
});
