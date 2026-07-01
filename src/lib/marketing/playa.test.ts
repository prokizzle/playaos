import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchPublicArt, fetchPublicEvents } from "./playa";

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

describe("fetchPublicEvents", () => {
  it("GETs /api/public/playa/events and returns the events array", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ events: [{ uid: "e1", title: "Yoga" }] }) });
    const events = await fetchPublicEvents();
    expect(mockFetch.mock.calls[0][0]).toBe("https://api.test/api/public/playa/events");
    expect(events).toEqual([{ uid: "e1", title: "Yoga" }]);
  });

  it("returns [] on a non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    expect(await fetchPublicEvents()).toEqual([]);
  });

  it("returns [] when the fetch throws (timeout/network)", async () => {
    mockFetch.mockRejectedValueOnce(new Error("timeout"));
    expect(await fetchPublicEvents()).toEqual([]);
  });

  it("returns [] when NEXT_PUBLIC_API_URL is unset (no call)", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    expect(await fetchPublicEvents()).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("fetchPublicArt", () => {
  it("GETs /api/public/playa/art and returns the art array", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ art: [{ uid: "a1", name: "Temple" }] }) });
    const art = await fetchPublicArt();
    expect(mockFetch.mock.calls[0][0]).toBe("https://api.test/api/public/playa/art");
    expect(art).toEqual([{ uid: "a1", name: "Temple" }]);
  });

  it("returns [] when the payload key is missing/malformed", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ art: "nope" }) });
    expect(await fetchPublicArt()).toEqual([]);
  });
});
