import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { campUrl, fetchPublicDirectory } from "./directory";

const mockFetch = vi.fn();
const originalEnv = process.env;

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch);
  process.env = { ...originalEnv, NEXT_PUBLIC_API_URL: "https://api.test", NEXT_PUBLIC_BASE_DOMAIN: "playaos.app" };
  mockFetch.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env = originalEnv;
});

describe("fetchPublicDirectory", () => {
  it("GETs /api/public/directory and returns the camps array", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ camps: [{ id: "c1", name: "Waffles", slug: "waffles" }] }),
    });
    const camps = await fetchPublicDirectory();
    expect(mockFetch.mock.calls[0][0]).toBe("https://api.test/api/public/directory");
    expect(camps).toEqual([{ id: "c1", name: "Waffles", slug: "waffles" }]);
  });

  it("passes community + q filters as query params", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ camps: [] }) });
    await fetchPublicDirectory({ community: "brc", q: "waffle" });
    const url = mockFetch.mock.calls[0][0] as string;
    expect(url).toContain("community=brc");
    expect(url).toContain("q=waffle");
  });

  it("returns [] on a non-ok response, a throw, or an unset API URL", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    expect(await fetchPublicDirectory()).toEqual([]);
    mockFetch.mockRejectedValueOnce(new Error("timeout"));
    expect(await fetchPublicDirectory()).toEqual([]);
    delete process.env.NEXT_PUBLIC_API_URL;
    expect(await fetchPublicDirectory()).toEqual([]);
  });
});

describe("campUrl", () => {
  it("builds the camp's public portal URL from the base domain", () => {
    expect(campUrl("waffles")).toBe("https://waffles.playaos.app");
  });

  it("returns '#' for a slug that could escape the subdomain (open-redirect guard)", () => {
    expect(campUrl("evil.com/")).toBe("#");
    expect(campUrl("foo@evil.com")).toBe("#");
    expect(campUrl("a.b")).toBe("#");
    expect(campUrl("")).toBe("#");
  });
});
