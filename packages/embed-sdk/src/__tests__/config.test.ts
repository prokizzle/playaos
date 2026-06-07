import { afterEach, describe, expect, it, vi } from "vitest";

import { clearConfigCache, fetchConfig } from "../config";

afterEach(() => {
  clearConfigCache();
});

describe("fetchConfig", () => {
  it("fetches config from the API endpoint", async () => {
    const mockConfig = {
      org: { name: "Test Camp", slug: "test-camp" },
      stripe: { publishableKey: null },
      theme: { primaryColor: null, fontFamily: null },
      features: { dues: true, directory: false, apply: true },
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockConfig,
    });

    const config = await fetchConfig("pk_live_test");

    expect(config.org.name).toBe("Test Camp");
    expect(config.features.dues).toBe(true);
    expect(config.features.directory).toBe(false);

    const url = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(url).toContain("camp_key=pk_live_test");
  });

  it("throws on non-OK response", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 404 });

    await expect(fetchConfig("pk_live_bad")).rejects.toThrow("Config fetch failed: 404");
  });

  it("caches and deduplicates concurrent requests", async () => {
    const mockConfig = {
      org: { name: "Cached", slug: "cached" },
      stripe: { publishableKey: null },
      theme: { primaryColor: null, fontFamily: null },
      features: { dues: true, directory: true, apply: true },
    };

    let callCount = 0;
    globalThis.fetch = vi.fn().mockImplementation(() => {
      callCount++;
      return Promise.resolve({ ok: true, json: async () => mockConfig });
    });

    // Three concurrent fetches — only one network request
    const [a, b, c] = await Promise.all([
      fetchConfig("pk_live_concurrent"),
      fetchConfig("pk_live_concurrent"),
      fetchConfig("pk_live_concurrent"),
    ]);

    expect(callCount).toBe(1);
    expect(a.org.slug).toBe("cached");
    expect(b.org.slug).toBe("cached");
    expect(c.org.slug).toBe("cached");
  });
});
