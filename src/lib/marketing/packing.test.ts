import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchPublicPackingList } from "./packing";

const mockFetch = vi.fn();
const originalEnv = process.env;

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch);
  process.env = { ...originalEnv, NEXT_PUBLIC_API_URL: "https://api.test" };
  mockFetch.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env = originalEnv;
});

describe("fetchPublicPackingList", () => {
  it("GETs /api/public/packing-list and returns the categories array", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ categories: [{ name: "Shelter", items: [{ name: "Tent", notes: null }] }] }),
    });
    const categories = await fetchPublicPackingList();
    expect(mockFetch.mock.calls[0][0]).toBe("https://api.test/api/public/packing-list");
    expect(categories).toEqual([{ name: "Shelter", items: [{ name: "Tent", notes: null }] }]);
  });

  it("drops malformed categories/items and coerces missing items to [] (no crash)", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        categories: [
          {}, // no name → dropped
          { name: "Bad items", items: "not-an-array" }, // items coerced to []
          { name: "Shelter", items: [{}, { name: "Tent" }, { name: "Stakes", notes: "6+" }] }, // {} dropped
        ],
      }),
    });
    const categories = await fetchPublicPackingList();
    expect(categories).toEqual([
      { name: "Bad items", items: [] },
      {
        name: "Shelter",
        items: [
          { name: "Tent", notes: null },
          { name: "Stakes", notes: "6+" },
        ],
      },
    ]);
  });

  it("returns [] on non-ok / throw / unset URL / malformed payload", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    expect(await fetchPublicPackingList()).toEqual([]);
    mockFetch.mockRejectedValueOnce(new Error("timeout"));
    expect(await fetchPublicPackingList()).toEqual([]);
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ categories: "nope" }) });
    expect(await fetchPublicPackingList()).toEqual([]);
    delete process.env.NEXT_PUBLIC_API_URL;
    expect(await fetchPublicPackingList()).toEqual([]);
  });
});
