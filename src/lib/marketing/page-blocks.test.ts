import type { Block } from "@playaos/ui-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadPageBlocks, resolveBlockAppUrls } from "./page-blocks";

describe("resolveBlockAppUrls", () => {
  it("replaces {APP_URL} in block props", () => {
    const blocks: ReadonlyArray<Block> = [
      {
        id: "cta-1",
        kind: "cta",
        props: {
          headline: "Join",
          body: "Start today",
          cta: { label: "Login", href: "{APP_URL}/login" },
        },
      },
    ];

    const resolved = resolveBlockAppUrls(blocks, "https://app.example.com/");
    expect(resolved[0]?.props).toMatchObject({
      cta: { label: "Login", href: "https://app.example.com/login" },
    });
  });
});

describe("loadPageBlocks", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-anon-key");
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  it("returns null when Supabase env vars are missing", async () => {
    vi.unstubAllEnvs();
    await expect(loadPageBlocks("home")).resolves.toBeNull();
  });

  it("returns blocks from PostgREST when fetch succeeds", async () => {
    const blocks: ReadonlyArray<Block> = [{ id: "hero-1", kind: "hero", props: { title: "Hi" } }];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ blocks }],
    });
    globalThis.fetch = fetchMock;

    await expect(loadPageBlocks("home")).resolves.toEqual(blocks);
    const requestUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestUrl).toContain("/rest/v1/page_blocks");
    expect(requestUrl).toContain("page_id=eq.home");
  });

  it("uses NEXT_PUBLIC_SUPABASE_ANON_KEY when the publishable key is missing", async () => {
    vi.unstubAllEnvs();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-next-anon-key");
    const blocks: ReadonlyArray<Block> = [{ id: "hero-1", kind: "hero", props: { title: "Hi" } }];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ blocks }],
    });
    globalThis.fetch = fetchMock;

    await expect(loadPageBlocks("home")).resolves.toEqual(blocks);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      headers: {
        apikey: "test-next-anon-key",
        Authorization: "Bearer test-next-anon-key",
      },
    });
  });

  it("returns null when fetch responds with an error status", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

    await expect(loadPageBlocks("features")).resolves.toBeNull();
  });
});
