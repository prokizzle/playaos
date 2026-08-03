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

const { mockListBmArt } = vi.hoisted(() => ({ mockListBmArt: vi.fn() }));

vi.mock("@playa-os/db", () => ({
  currentBmYear: () => 2026,
  listBmArt: (...args: unknown[]) => mockListBmArt(...args),
  describeAvailability: (a: { state: string }) => (a.state === "ok" ? null : "No 2026 art installations yet."),
}));

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";

import { GET } from "./route";

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/member/playa/art");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const sampleArt = [
  {
    uid: "art-1",
    name: "Burning Temple",
    artist: "Temple Crew",
    description: "A sacred space for reflection",
    year: 2026,
    location: { hour: 12, minute: 0, distance: 2000, category: "Open Playa", gps_latitude: null, gps_longitude: null },
    locationString: "12:00 2000ft",
    images: [{ thumbnail_url: "https://example.com/temple.jpg", gallery_ref: null }],
    url: "https://example.com/temple",
    hometown: null,
  },
  {
    uid: "art-2",
    name: "Metal Lotus",
    artist: "Steel Dreams",
    description: "Giant lotus flower made of recycled steel",
    year: 2026,
    location: null,
    locationString: null,
    images: [],
    url: null,
    hometown: null,
  },
  {
    uid: "art-3",
    name: "Aurora Borealis",
    artist: "Light Collective",
    description: "LED light installation simulating the northern lights",
    year: 2026,
    location: null,
    locationString: null,
    images: [{ thumbnail_url: "https://example.com/aurora.jpg", gallery_ref: null }],
    url: null,
    hometown: null,
  },
];

describe("GET /api/member/playa/art", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      error: null,
    });
    mockListBmArt.mockResolvedValue({ items: sampleArt, total: sampleArt.length, availability: { state: "ok" } });
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Missing or invalid authorization header" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns paginated art installations", async () => {
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(3);
    expect(body.pagination.totalCount).toBe(3);
  });

  it("pushes the search query into full-text search rather than filtering in memory", async () => {
    mockListBmArt.mockResolvedValue({
      items: [sampleArt[1]],
      total: 1,
      availability: { state: "ok" },
    });
    const res = await GET(makeRequest({ q: "lotus" }));
    const body = await res.json();
    expect(body.art).toHaveLength(1);
    expect(body.art[0].name).toBe("Metal Lotus");
    expect(mockListBmArt).toHaveBeenCalledWith(expect.objectContaining({ query: "lotus" }));
  });

  it("paginates in SQL, passing limit and offset", async () => {
    mockListBmArt.mockResolvedValue({ items: [], total: 0, availability: { state: "ok" } });
    await GET(makeRequest({ page: "3" }));
    expect(mockListBmArt).toHaveBeenCalledWith(expect.objectContaining({ limit: 60, offset: 120 }));
  });

  it("maps the BM shape to camelCase with thumbnail + location string", async () => {
    const res = await GET(makeRequest());
    const body = await res.json();
    const temple = body.art.find((a: { name: string }) => a.name === "Burning Temple");
    expect(temple).toMatchObject({
      id: "art-1",
      thumbnailUrl: "https://example.com/temple.jpg",
      locationString: "12:00 2000ft",
    });
    expect(temple).toHaveProperty("location");
    expect(temple).not.toHaveProperty("images");
    expect(temple).not.toHaveProperty("contact_email");
  });

  it("returns null thumbnail when there are no images", async () => {
    const res = await GET(makeRequest());
    const body = await res.json();
    const lotus = body.art.find((a: { name: string }) => a.name === "Metal Lotus");
    expect(lotus.thumbnailUrl).toBeNull();
  });

  it("returns an empty list (200) when there is no art", async () => {
    mockListBmArt.mockResolvedValue({ items: [], total: 0, availability: { state: "ok" } });
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(0);
  });

  it("explains an empty year with a note instead of a 503", async () => {
    // Pre-PLA-992 an empty list plus a missing BURNING_MAN_API_KEY meant 503.
    // The data is local now, so "empty" is a fact about the dataset, not about
    // our configuration — and the note says which kind of empty it is.
    mockListBmArt.mockResolvedValue({
      items: [],
      total: 0,
      availability: { state: "not_published", lastCheckedAt: null, fallback: null },
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toEqual([]);
    expect(body.note).toBe("No 2026 art installations yet.");
  });

  it("returns 500 when the data source throws", async () => {
    mockListBmArt.mockRejectedValue(new Error("boom"));
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch playa art");
  });
});
