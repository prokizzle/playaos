import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockListBmEvents, mockListBmArt } = vi.hoisted(() => ({
  mockListBmEvents: vi.fn(),
  mockListBmArt: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  currentBmYear: () => 2026,
  listBmEvents: (...args: unknown[]) => mockListBmEvents(...args),
  listBmArt: (...args: unknown[]) => mockListBmArt(...args),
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
});
