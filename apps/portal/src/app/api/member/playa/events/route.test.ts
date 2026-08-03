import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

const { mockListBmEvents, mockListBmEventTypes } = vi.hoisted(() => ({
  mockListBmEvents: vi.fn(),
  mockListBmEventTypes: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  currentBmYear: () => 2026,
  listBmEvents: (...args: unknown[]) => mockListBmEvents(...args),
  listBmEventTypes: (...args: unknown[]) => mockListBmEventTypes(...args),
  describeAvailability: (a: { state: string }) => (a.state === "ok" ? null : "No 2026 events yet."),
}));

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";

import { GET } from "./route";

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/member/playa/events");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const sampleEvents = [
  {
    uid: "evt-1",
    title: "Sunrise Ceremony",
    description: "Morning ceremony at the temple",
    eventType: { label: "Ceremony", abbr: "cere" },
    year: 2026,
    occurrenceSet: [{ start_time: "2026-08-25T06:00:00Z", end_time: "2026-08-25T07:00:00Z" }],
    hostedByCampName: "Temple Crew",
    locatedAtArtName: null,
    url: "https://example.com/sunrise",
    otherLocation: null,
  },
  {
    uid: "evt-2",
    title: "DJ Night",
    description: "Electronic music all night",
    eventType: { label: "Music", abbr: "musi" },
    year: 2026,
    occurrenceSet: [{ start_time: "2026-08-26T22:00:00Z", end_time: "2026-08-27T06:00:00Z" }],
    hostedByCampName: "Bass Camp",
    locatedAtArtName: null,
    url: null,
    otherLocation: null,
  },
  {
    uid: "evt-3",
    title: "Yoga Flow",
    description: "Gentle morning yoga",
    eventType: { label: "Workshop", abbr: "work" },
    year: 2026,
    occurrenceSet: [{ start_time: "2026-08-25T08:00:00Z", end_time: "2026-08-25T09:00:00Z" }],
    hostedByCampName: "Zen Camp",
    locatedAtArtName: null,
    url: null,
    otherLocation: null,
  },
];

describe("GET /api/member/playa/events", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      error: null,
    });
    // SQL returns them already ordered by first occurrence.
    const chronological = [sampleEvents[0], sampleEvents[2], sampleEvents[1]];
    mockListBmEvents.mockResolvedValue({
      items: chronological,
      total: chronological.length,
      availability: { state: "ok" },
    });
    mockListBmEventTypes.mockResolvedValue(["Ceremony", "Music", "Workshop"]);
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Missing or invalid authorization header" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns paginated events with unique type labels", async () => {
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(3);
    expect(body.pagination.totalCount).toBe(3);
    expect(body.eventTypes).toEqual(expect.arrayContaining(["Ceremony", "Music", "Workshop"]));
  });

  it("pushes the search query into full-text search rather than filtering in memory", async () => {
    mockListBmEvents.mockResolvedValue({ items: [sampleEvents[2]], total: 1, availability: { state: "ok" } });
    const res = await GET(makeRequest({ q: "yoga" }));
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("Yoga Flow");
    expect(mockListBmEvents).toHaveBeenCalledWith(expect.objectContaining({ query: "yoga" }));
  });

  it("filters events by type label in SQL", async () => {
    mockListBmEvents.mockResolvedValue({ items: [sampleEvents[1]], total: 1, availability: { state: "ok" } });
    const res = await GET(makeRequest({ type: "Music" }));
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("DJ Night");
    expect(mockListBmEvents).toHaveBeenCalledWith(expect.objectContaining({ eventType: "Music" }));
  });

  it("combines search and type filters, both in SQL", async () => {
    mockListBmEvents.mockResolvedValue({ items: [sampleEvents[0]], total: 1, availability: { state: "ok" } });
    const res = await GET(makeRequest({ q: "temple", type: "Ceremony" }));
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("Sunrise Ceremony");
    expect(mockListBmEvents).toHaveBeenCalledWith(expect.objectContaining({ query: "temple", eventType: "Ceremony" }));
  });

  it("searches by hosting camp name", async () => {
    // Camp name lives in bm_camps, so this only works because listBmEvents ORs
    // the joined camp's vector into the match — the old in-memory version
    // compared against the raw camp uid and never matched a name at all.
    mockListBmEvents.mockResolvedValue({ items: [sampleEvents[1]], total: 1, availability: { state: "ok" } });
    const res = await GET(makeRequest({ q: "bass camp" }));
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].hostedByCamp).toBe("Bass Camp");
    expect(mockListBmEvents).toHaveBeenCalledWith(expect.objectContaining({ query: "bass camp" }));
  });

  it("asks Postgres for chronological order, not alphabetical", async () => {
    // The pre-PLA-992 route sorted by the first occurrence start time in JS.
    // Ordering moved into SQL, so the contract is that this route requests
    // start_time ordering — the default is title, which would silently turn a
    // schedule into an alphabetical list.
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.events.map((e: { title: string }) => e.title)).toEqual(["Sunrise Ceremony", "Yoga Flow", "DJ Night"]);
    expect(mockListBmEvents).toHaveBeenCalledWith(expect.objectContaining({ orderBy: "start_time" }));
  });

  it("pushes the type filter into SQL so totalCount stays the filtered count", async () => {
    // The first version fetched 5000 rows and filtered here, then reported the
    // post-filter page length as totalCount — pagination past page 1 was wrong.
    mockListBmEvents.mockResolvedValue({ items: [sampleEvents[0]], total: 137, availability: { state: "ok" } });
    const res = await GET(makeRequest({ type: "Ceremony", page: "2" }));
    const body = await res.json();

    expect(mockListBmEvents).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "Ceremony", limit: 50, offset: 50 }),
    );
    expect(body.pagination.totalCount).toBe(137);
    expect(body.pagination.totalPages).toBe(3);
  });

  it("explains an empty year with a note instead of a 503", async () => {
    mockListBmEvents.mockResolvedValue({
      items: [],
      total: 0,
      availability: { state: "not_published", lastCheckedAt: null, fallback: null },
    });
    mockListBmEventTypes.mockResolvedValue([]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toEqual([]);
    expect(body.note).toBe("No 2026 events yet.");
  });

  it("maps the BM shape to camelCase response fields", async () => {
    mockListBmEvents.mockResolvedValue({ items: [sampleEvents[0]], total: 1, availability: { state: "ok" } });
    const res = await GET(makeRequest());
    const body = await res.json();
    const event = body.events[0];
    expect(event).toMatchObject({ id: "evt-1", eventType: "Ceremony", hostedByCamp: "Temple Crew" });
    expect(event).toHaveProperty("occurrences");
    expect(event).not.toHaveProperty("event_type");
    expect(event).not.toHaveProperty("hosted_by_camp");
  });
});
