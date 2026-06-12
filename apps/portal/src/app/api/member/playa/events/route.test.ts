import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockFetch = vi.fn();
global.fetch = mockFetch;

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
}));

// Reset module between tests to clear the in-memory cache
let GET: (request: NextRequest) => Promise<Response>;

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/member/playa/events");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const sampleEvents = [
  {
    id: "evt-1",
    title: "Sunrise Ceremony",
    description: "Morning ceremony at the temple",
    event_type: "ceremony",
    year: 2026,
    occurrence_set: [{ start_time: "2026-08-25T06:00:00Z", end_time: "2026-08-25T07:00:00Z" }],
    hosted_by_camp: "Temple Crew",
    located_at_art: null,
    url: "https://example.com/sunrise",
    contact: null,
  },
  {
    id: "evt-2",
    title: "DJ Night",
    description: "Electronic music all night",
    event_type: "music",
    year: 2026,
    occurrence_set: [{ start_time: "2026-08-26T22:00:00Z", end_time: "2026-08-27T06:00:00Z" }],
    hosted_by_camp: "Bass Camp",
    located_at_art: null,
    url: null,
    contact: null,
  },
  {
    id: "evt-3",
    title: "Yoga Flow",
    description: "Gentle morning yoga",
    event_type: "workshop",
    year: 2026,
    occurrence_set: [{ start_time: "2026-08-25T08:00:00Z", end_time: "2026-08-25T09:00:00Z" }],
    hosted_by_camp: "Zen Camp",
    located_at_art: null,
    url: null,
    contact: null,
  },
];

describe("GET /api/member/playa/events", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();

    // Re-mock after resetModules
    vi.mock("@playa-os/portal-infra/api/auth", () => ({
      getAuthenticatedUser: vi.fn(),
      apiError: (message: string, status: number) =>
        new Response(JSON.stringify({ error: message }), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      apiSuccess: <T>(data: T, status = 200) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
    }));

    vi.mock("@sentry/nextjs", () => ({
      captureException: vi.fn(),
      addBreadcrumb: vi.fn(),
    }));

    // Set env before importing the module (cache uses it)
    process.env.BURNING_MAN_API_KEY = "test-api-key";

    const mod = await import("./route");
    GET = mod.GET;

    const authMod = await import("@playa-os/portal-infra/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      error: null,
    });
  });

  it("returns 401 if not authenticated", async () => {
    const authMod = await import("@playa-os/portal-infra/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns paginated events", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleEvents),
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(3);
    expect(body.pagination.totalCount).toBe(3);
    expect(body.pagination.page).toBe(1);
    expect(body.eventTypes).toContain("ceremony");
    expect(body.eventTypes).toContain("music");
    expect(body.eventTypes).toContain("workshop");
  });

  it("filters events by search query", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleEvents),
    });

    const res = await GET(makeRequest({ q: "yoga" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("Yoga Flow");
  });

  it("filters events by type", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleEvents),
    });

    const res = await GET(makeRequest({ type: "music" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("DJ Night");
  });

  it("combines search and type filters", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleEvents),
    });

    const res = await GET(makeRequest({ q: "temple", type: "ceremony" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("Sunrise Ceremony");
  });

  it("searches by hosted_by_camp", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleEvents),
    });

    const res = await GET(makeRequest({ q: "bass camp" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(1);
    expect(body.events[0].title).toBe("DJ Night");
  });

  it("sorts events by occurrence start time", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleEvents),
    });

    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.events[0].title).toBe("Sunrise Ceremony"); // 06:00
    expect(body.events[1].title).toBe("Yoga Flow"); // 08:00
    expect(body.events[2].title).toBe("DJ Night"); // 22:00
  });

  it("returns 503 when API key is not configured", async () => {
    delete process.env.BURNING_MAN_API_KEY;

    // Need to re-import after changing env
    vi.resetModules();
    vi.mock("@playa-os/portal-infra/api/auth", () => ({
      getAuthenticatedUser: vi.fn(),
      apiError: (message: string, status: number) =>
        new Response(JSON.stringify({ error: message }), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      apiSuccess: <T>(data: T, status = 200) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
    }));
    vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));

    const mod = await import("./route");
    const authMod = await import("@playa-os/portal-infra/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      error: null,
    });

    const res = await mod.GET(makeRequest());
    expect(res.status).toBe(503);
  });

  it("returns camelCase response fields", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve([sampleEvents[0]]),
    });

    const res = await GET(makeRequest());
    const body = await res.json();
    const event = body.events[0];
    expect(event).toHaveProperty("eventType");
    expect(event).toHaveProperty("hostedByCamp");
    expect(event).toHaveProperty("locatedAtArt");
    expect(event).toHaveProperty("occurrences");
    expect(event).not.toHaveProperty("event_type");
    expect(event).not.toHaveProperty("hosted_by_camp");
  });

  it("returns 200 with empty events when upstream API returns non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false });

    // With key set but API returning non-ok, fetchPlayaEvents returns []
    // and since key IS set, the 503 guard doesn't fire
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(0);
  });

  it("returns 500 when an unexpected error is thrown", async () => {
    mockFetch.mockRejectedValueOnce(new Error("Network failure"));

    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch playa events");
  });

  it("returns empty events list with api key present when api returns empty array", async () => {
    // API key is set but upstream returns empty (off-season)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve([]),
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(0);
    expect(body.pagination.totalCount).toBe(0);
  });

  it("uses in-memory cache on second request within same module instance", async () => {
    // First request populates the cache
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleEvents),
    });
    const res1 = await GET(makeRequest());
    expect(res1.status).toBe(200);

    // Second request should use cache — fetch should NOT be called again
    const res2 = await GET(makeRequest());
    expect(res2.status).toBe(200);
    // Fetch was only called once for both requests
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const body = await res2.json();
    expect(body.events).toHaveLength(3);
  });
});
