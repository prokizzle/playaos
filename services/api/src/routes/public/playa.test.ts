import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockListBmEvents,
  mockListBmArt,
  mockListBmCamps,
  mockBmPlayaStats,
  mockListSimilarBmCamps,
  mockListSimilarBmEvents,
} = vi.hoisted(() => ({
  mockListBmEvents: vi.fn(),
  mockListBmArt: vi.fn(),
  mockListBmCamps: vi.fn(),
  mockBmPlayaStats: vi.fn(),
  mockListSimilarBmCamps: vi.fn(),
  mockListSimilarBmEvents: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  currentBmYear: () => 2026,
  listBmEvents: (...args: unknown[]) => mockListBmEvents(...args),
  listBmArt: (...args: unknown[]) => mockListBmArt(...args),
  listBmCamps: (...args: unknown[]) => mockListBmCamps(...args),
  bmPlayaStats: (...args: unknown[]) => mockBmPlayaStats(...args),
  listSimilarBmCamps: (...args: unknown[]) => mockListSimilarBmCamps(...args),
  listSimilarBmEvents: (...args: unknown[]) => mockListSimilarBmEvents(...args),
  describeAvailability: (availability: { state: string }) =>
    availability.state === "ok" ? null : "No 2026 events have been published yet.",
}));

import { publicPlaya } from "./playa";

const okEvents = {
  items: [{ uid: "e1", title: "Sunrise yoga", hostedByCampName: "Camp Zen" }],
  total: 1,
  availability: { state: "ok" },
};
const okArt = { items: [{ uid: "a1", name: "The Man" }], total: 1, availability: { state: "ok" } };

describe("public playa endpoints", () => {
  beforeEach(() => vi.clearAllMocks());

  it("serves events anonymously from Postgres", async () => {
    mockListBmEvents.mockResolvedValueOnce(okEvents);
    const res = await publicPlaya.request("/events");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ events: okEvents.items, total: 1, year: 2026, note: null });
  });

  it("serves art anonymously from Postgres", async () => {
    mockListBmArt.mockResolvedValueOnce(okArt);
    const res = await publicPlaya.request("/art");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ art: okArt.items, total: 1, year: 2026, note: null });
  });

  it("passes year and query through to the query layer", async () => {
    mockListBmEvents.mockResolvedValueOnce(okEvents);
    await publicPlaya.request("/events?year=2025&query=yoga");
    expect(mockListBmEvents).toHaveBeenCalledWith({ year: 2025, query: "yoga" });
  });

  it("explains an empty year instead of returning a bare empty list", async () => {
    // The point of the availability verdict: a caller cannot tell "unpublished"
    // from "our sync broke" by looking at `[]`.
    mockListBmEvents.mockResolvedValueOnce({
      items: [],
      total: 0,
      availability: { state: "not_published", lastCheckedAt: null, fallback: null },
    });
    const res = await publicPlaya.request("/events");
    const body = (await res.json()) as { events: unknown[]; note: string | null };
    expect(body.events).toEqual([]);
    expect(body.note).toBe("No 2026 events have been published yet.");
  });

  it("rejects an out-of-range year rather than silently returning nothing", async () => {
    const res = await publicPlaya.request("/events?year=1234");
    expect(res.status).toBe(400);
    // Capitalised to match the sibling public routes ("Invalid listing id" etc.).
    expect(await res.json()).toEqual({ error: "Invalid year" });
    expect(mockListBmEvents).not.toHaveBeenCalled();
  });

  it("rejects a non-numeric year", async () => {
    const res = await publicPlaya.request("/art?year=abc");
    expect(res.status).toBe(400);
    expect(mockListBmArt).not.toHaveBeenCalled();
  });

  it("serves camps anonymously (PLA-1111)", async () => {
    mockListBmCamps.mockResolvedValueOnce({
      items: [{ uid: "c1", name: "Waffles" }],
      total: 1,
      availability: { state: "ok" },
    });
    const res = await publicPlaya.request("/camps?year=2026");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ total: 1, year: 2026, note: null });
  });

  it("serves playa stats (PLA-1111)", async () => {
    mockBmPlayaStats.mockResolvedValueOnce({ events: 10, camps: 4, art: 2 });
    const res = await publicPlaya.request("/stats");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stats: { events: 10, camps: 4, art: 2 }, year: 2026 });
  });

  it("requires uid for similar camps", async () => {
    const res = await publicPlaya.request("/similar/camps");
    expect(res.status).toBe(400);
    expect(mockListSimilarBmCamps).not.toHaveBeenCalled();
  });

  it("serves similar camps (PLA-1111)", async () => {
    mockListSimilarBmCamps.mockResolvedValueOnce({
      items: [{ uid: "c2", name: "Neighbor" }],
      availability: { state: "ok" },
    });
    const res = await publicPlaya.request("/similar/camps?uid=c1&year=2026&limit=5");
    expect(res.status).toBe(200);
    expect(mockListSimilarBmCamps).toHaveBeenCalledWith({ year: 2026, seedUid: "c1", limit: 5 });
    expect(await res.json()).toMatchObject({ year: 2026, uid: "c1", note: null });
  });

  it("serves similar events (PLA-1111)", async () => {
    mockListSimilarBmEvents.mockResolvedValueOnce({ items: [], availability: { state: "no_neighbours" } });
    const res = await publicPlaya.request("/similar/events?uid=e1");
    expect(res.status).toBe(200);
    expect(mockListSimilarBmEvents).toHaveBeenCalledWith({ year: 2026, seedUid: "e1", limit: 10 });
  });
});
