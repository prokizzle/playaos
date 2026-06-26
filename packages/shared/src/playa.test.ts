import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { __resetPlayaCaches, fetchPlayaArt, fetchPlayaEvents } from "./playa";

const fetchMock = vi.fn();

function okJson(data: unknown): Response {
  return { ok: true, json: async () => data } as unknown as Response;
}

beforeEach(() => {
  __resetPlayaCaches();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("BURNING_MAN_API_KEY", "test-key");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("shared playa BM data", () => {
  it("fetches events with the apikey header and caches the result", async () => {
    fetchMock.mockResolvedValue(okJson([{ id: "e1", title: "Sunrise yoga" }]));

    const first = await fetchPlayaEvents();
    expect(first).toEqual([{ id: "e1", title: "Sunrise yoga" }]);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/events?year=");
    expect(init.headers).toMatchObject({ Authorization: "apikey test-key" });

    await fetchPlayaEvents();
    expect(fetchMock).toHaveBeenCalledTimes(1); // second call served from cache
  });

  it("fetches art from the /art endpoint", async () => {
    fetchMock.mockResolvedValue(okJson([{ id: "a1", name: "The Man" }]));
    await fetchPlayaArt();
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("/art?year=");
  });

  it("returns [] (and skips the fetch) when the API key is missing", async () => {
    vi.stubEnv("BURNING_MAN_API_KEY", "");
    expect(await fetchPlayaEvents()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns [] on a non-ok response", async () => {
    fetchMock.mockResolvedValue({ ok: false } as Response);
    expect(await fetchPlayaArt()).toEqual([]);
  });

  it("returns [] when fetch rejects (network error) instead of throwing", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    await expect(fetchPlayaEvents()).resolves.toEqual([]);
  });

  it("does NOT cache failures — a later call retries", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false } as Response);
    expect(await fetchPlayaEvents()).toEqual([]);

    fetchMock.mockResolvedValueOnce(okJson([{ id: "e1", title: "Recovered" }]));
    expect(await fetchPlayaEvents()).toEqual([{ id: "e1", title: "Recovered" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2); // the failure wasn't cached
  });

  it("de-dupes concurrent cold-cache calls into one fetch", async () => {
    fetchMock.mockResolvedValue(okJson([{ id: "e1", title: "x" }]));
    await Promise.all([fetchPlayaEvents(), fetchPlayaEvents(), fetchPlayaEvents()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns [] when the 200 payload is not an array", async () => {
    fetchMock.mockResolvedValue(okJson({ error: "boom" }));
    await expect(fetchPlayaEvents()).resolves.toEqual([]);
  });

  it("deeply freezes cached data so callers can't corrupt the shared cache", async () => {
    fetchMock.mockResolvedValue(okJson([{ id: "e1", title: "x" }]));
    const a = await fetchPlayaEvents();
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a[0])).toBe(true);
    expect(() => {
      (a[0] as { title: string }).title = "evil";
    }).toThrow();

    const b = await fetchPlayaEvents(); // served from cache
    expect(b[0].title).toBe("x"); // cache uncorrupted
  });
});
