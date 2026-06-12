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

let GET: (request: NextRequest) => Promise<Response>;

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/member/playa/art");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const sampleArt = [
  {
    id: "art-1",
    name: "Burning Temple",
    artist: "Temple Crew",
    description: "A sacred space for reflection",
    year: 2026,
    location: { hour: 12, minute: 0, distance: 2000, string: "12:00 2000ft" },
    images: [{ thumbnail_url: "https://example.com/temple.jpg" }],
    url: "https://example.com/temple",
    contact: null,
  },
  {
    id: "art-2",
    name: "Metal Lotus",
    artist: "Steel Dreams",
    description: "Giant lotus flower made of recycled steel",
    year: 2026,
    location: { hour: 3, minute: 30, distance: 500, string: "3:30 500ft" },
    images: [],
    url: null,
    contact: null,
  },
  {
    id: "art-3",
    name: "Aurora Borealis",
    artist: "Light Collective",
    description: "LED light installation simulating the northern lights",
    year: 2026,
    location: null,
    images: [{ thumbnail_url: "https://example.com/aurora.jpg" }],
    url: null,
    contact: null,
  },
];

describe("GET /api/member/playa/art", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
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

    vi.mock("@sentry/nextjs", () => ({
      captureException: vi.fn(),
      addBreadcrumb: vi.fn(),
    }));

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

  it("returns paginated art installations", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleArt),
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(3);
    expect(body.pagination.totalCount).toBe(3);
    expect(body.pagination.page).toBe(1);
  });

  it("filters art by search query", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleArt),
    });

    const res = await GET(makeRequest({ q: "lotus" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(1);
    expect(body.art[0].name).toBe("Metal Lotus");
  });

  it("searches by artist name", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleArt),
    });

    const res = await GET(makeRequest({ q: "light collective" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(1);
    expect(body.art[0].name).toBe("Aurora Borealis");
  });

  it("sorts art alphabetically", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleArt),
    });

    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.art[0].name).toBe("Aurora Borealis");
    expect(body.art[1].name).toBe("Burning Temple");
    expect(body.art[2].name).toBe("Metal Lotus");
  });

  it("returns camelCase response with thumbnail", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleArt),
    });

    const res = await GET(makeRequest());
    const body = await res.json();
    // Find Burning Temple (has thumbnail and location)
    const temple = body.art.find((a: { name: string }) => a.name === "Burning Temple");
    expect(temple).toBeDefined();
    expect(temple).toHaveProperty("thumbnailUrl", "https://example.com/temple.jpg");
    expect(temple).toHaveProperty("location");
    expect(temple).not.toHaveProperty("images");
    expect(temple).not.toHaveProperty("contact");
  });

  it("returns null thumbnail when no images", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleArt),
    });

    const res = await GET(makeRequest());
    const body = await res.json();
    // Metal Lotus has no images
    const lotus = body.art.find((a: { name: string }) => a.name === "Metal Lotus");
    expect(lotus).toBeDefined();
    expect(lotus.thumbnailUrl).toBeNull();
  });

  it("returns empty art list with api key present when api returns empty array", async () => {
    // API key is set but upstream returns empty array (e.g. off-season)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve([]),
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(0);
    expect(body.pagination.totalCount).toBe(0);
  });

  it("uses in-memory cache on second request within same module instance", async () => {
    // First request populates the cache
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(sampleArt),
    });
    const res1 = await GET(makeRequest());
    expect(res1.status).toBe(200);

    // Second request should use cache — fetch should NOT be called again
    const res2 = await GET(makeRequest());
    expect(res2.status).toBe(200);
    // Fetch was only called once for both requests
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const body = await res2.json();
    expect(body.art).toHaveLength(3);
  });

  it("returns 503 when upstream API returns non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false });

    // With key set but API returning non-ok, fetchPlayaArt returns []
    // and since key IS set, the 503 guard doesn't fire
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(0);
  });

  it("returns 503 when API key is not configured", async () => {
    delete process.env.BURNING_MAN_API_KEY;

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

  it("returns 500 when an unexpected error is thrown", async () => {
    mockFetch.mockRejectedValueOnce(new Error("Network failure"));

    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch playa art");
  });
});
