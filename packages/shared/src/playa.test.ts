import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { __resetPlayaCaches, fetchPlayaArt, fetchPlayaEvents, playaCampSchema } from "./playa";

const fetchMock = vi.fn();

function okJson(data: unknown): Response {
  return { ok: true, json: async () => data } as unknown as Response;
}

const VALID_EVENT = { uid: "e1", title: "Sunrise yoga", year: 2026, event_type: { label: "Class", abbr: "cls" } };
const VALID_ART = { uid: "a1", name: "The Man", year: 2026, artist: "BM" };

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
  it("fetches events from /event with the X-API-Key header and caches the result", async () => {
    fetchMock.mockResolvedValue(okJson([VALID_EVENT]));

    const first = await fetchPlayaEvents();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ uid: "e1", title: "Sunrise yoga", event_type: { label: "Class" } });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("https://api.burningman.org/api/event?year=");
    expect(init.headers).toMatchObject({ "X-API-Key": "test-key" });

    await fetchPlayaEvents();
    expect(fetchMock).toHaveBeenCalledTimes(1); // second call served from cache
  });

  it("fetches art from the /art endpoint", async () => {
    fetchMock.mockResolvedValue(okJson([VALID_ART]));
    await fetchPlayaArt();
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("https://api.burningman.org/api/art?year=");
  });

  it("returns [] (and skips the fetch) when the API key is missing", async () => {
    vi.stubEnv("BURNING_MAN_API_KEY", "");
    expect(await fetchPlayaEvents()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns [] on a non-ok response", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 } as Response);
    expect(await fetchPlayaArt()).toEqual([]);
  });

  it("returns [] when fetch rejects (network error) instead of throwing", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    await expect(fetchPlayaEvents()).resolves.toEqual([]);
  });

  it("returns [] when the payload is not an array", async () => {
    fetchMock.mockResolvedValue(okJson({ error: "boom" }));
    await expect(fetchPlayaEvents()).resolves.toEqual([]);
  });

  it("drops items that fail schema validation, keeping the valid remainder", async () => {
    fetchMock.mockResolvedValue(okJson([VALID_EVENT, { uid: "bad", year: 2026 /* missing title */ }, { nope: true }]));
    const events = await fetchPlayaEvents();
    expect(events).toHaveLength(1);
    expect(events[0].uid).toBe("e1");
  });

  it("degrades to [] (and does not cache) when a non-empty payload fully fails validation", async () => {
    fetchMock.mockResolvedValueOnce(okJson([{ nope: true }, { also: "bad" }]));
    expect(await fetchPlayaEvents()).toEqual([]);

    fetchMock.mockResolvedValueOnce(okJson([VALID_EVENT]));
    expect(await fetchPlayaEvents()).toHaveLength(1); // retried — failure wasn't cached
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does NOT cache failures — a later call retries", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    expect(await fetchPlayaEvents()).toEqual([]);

    fetchMock.mockResolvedValueOnce(okJson([VALID_EVENT]));
    expect(await fetchPlayaEvents()).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("de-dupes concurrent cold-cache calls into one fetch", async () => {
    fetchMock.mockResolvedValue(okJson([VALID_EVENT]));
    await Promise.all([fetchPlayaEvents(), fetchPlayaEvents(), fetchPlayaEvents()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("deeply freezes cached data so callers can't corrupt the shared cache", async () => {
    fetchMock.mockResolvedValue(okJson([VALID_EVENT]));
    const a = await fetchPlayaEvents();
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a[0])).toBe(true);
    expect(() => {
      (a[0] as { title: string }).title = "evil";
    }).toThrow();

    const b = await fetchPlayaEvents(); // served from cache
    expect(b[0].title).toBe("Sunrise yoga"); // cache uncorrupted
  });

  it("playaCampSchema accepts CampModel-shaped payloads", () => {
    expect(
      playaCampSchema.safeParse({
        uid: "camp-1",
        name: "Census Lab",
        year: 2026,
        accepting_campers: true,
        contact_email: "census@burningman.org",
      }).success,
    ).toBe(true);
    expect(playaCampSchema.safeParse({ uid: "x", year: 2026 }).success).toBe(false);
  });
});
