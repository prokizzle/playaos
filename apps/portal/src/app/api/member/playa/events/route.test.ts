import type { NextRequest } from "next/server";

import type { PlayaEvent } from "@playa-os/shared/playa";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

vi.mock("@playa-os/shared/playa", () => ({ fetchPlayaEvents: vi.fn() }));

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { fetchPlayaEvents } from "@playa-os/shared/playa";

import { GET } from "./route";

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/member/playa/events");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const sampleEvents: PlayaEvent[] = [
  {
    uid: "evt-1",
    title: "Sunrise Ceremony",
    description: "Morning ceremony at the temple",
    event_type: { label: "Ceremony", abbr: "cere" },
    year: 2026,
    occurrence_set: [{ start_time: "2026-08-25T06:00:00Z", end_time: "2026-08-25T07:00:00Z" }],
    hosted_by_camp: "Temple Crew",
    located_at_art: null,
    url: "https://example.com/sunrise",
    contact: null,
  },
  {
    uid: "evt-2",
    title: "DJ Night",
    description: "Electronic music all night",
    event_type: { label: "Music", abbr: "musi" },
    year: 2026,
    occurrence_set: [{ start_time: "2026-08-26T22:00:00Z", end_time: "2026-08-27T06:00:00Z" }],
    hosted_by_camp: "Bass Camp",
    located_at_art: null,
    url: null,
    contact: null,
  },
  {
    uid: "evt-3",
    title: "Yoga Flow",
    description: "Gentle morning yoga",
    event_type: { label: "Workshop", abbr: "work" },
    year: 2026,
    occurrence_set: [{ start_time: "2026-08-25T08:00:00Z", end_time: "2026-08-25T09:00:00Z" }],
    hosted_by_camp: "Zen Camp",
    located_at_art: null,
    url: null,
    contact: null,
  },
];

describe("GET /api/member/playa/events", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.BURNING_MAN_API_KEY = "test-api-key";
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      error: null,
    });
    vi.mocked(fetchPlayaEvents).mockResolvedValue(sampleEvents);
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

  it("filters events by search query", async () => {
    const res = await GET(makeRequest({ q: "yoga" }));
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("Yoga Flow");
  });

  it("filters events by type label", async () => {
    const res = await GET(makeRequest({ type: "Music" }));
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("DJ Night");
  });

  it("combines search and type filters", async () => {
    const res = await GET(makeRequest({ q: "temple", type: "Ceremony" }));
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("Sunrise Ceremony");
  });

  it("searches by hosted_by_camp", async () => {
    const res = await GET(makeRequest({ q: "bass camp" }));
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("DJ Night");
  });

  it("sorts events by occurrence start time", async () => {
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.events.map((e: { title: string }) => e.title)).toEqual(["Sunrise Ceremony", "Yoga Flow", "DJ Night"]);
  });

  it("returns 503 when no data and the API key is not configured", async () => {
    delete process.env.BURNING_MAN_API_KEY;
    vi.mocked(fetchPlayaEvents).mockResolvedValue([]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(503);
  });

  it("maps the BM shape to camelCase response fields", async () => {
    vi.mocked(fetchPlayaEvents).mockResolvedValue([sampleEvents[0]]);
    const res = await GET(makeRequest());
    const body = await res.json();
    const event = body.events[0];
    expect(event).toMatchObject({ id: "evt-1", eventType: "Ceremony", hostedByCamp: "Temple Crew" });
    expect(event).toHaveProperty("occurrences");
    expect(event).not.toHaveProperty("event_type");
    expect(event).not.toHaveProperty("hosted_by_camp");
  });
});
