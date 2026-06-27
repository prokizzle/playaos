import type { NextRequest } from "next/server";

import type { PlayaArt } from "@playa-os/shared/playa";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

vi.mock("@playa-os/shared/playa", () => ({ fetchPlayaArt: vi.fn() }));

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { fetchPlayaArt } from "@playa-os/shared/playa";

import { GET } from "./route";

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/member/playa/art");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const sampleArt: PlayaArt[] = [
  {
    uid: "art-1",
    name: "Burning Temple",
    artist: "Temple Crew",
    description: "A sacred space for reflection",
    year: 2026,
    location: { hour: 12, minute: 0, distance: 2000, category: "Open Playa", gps_latitude: null, gps_longitude: null },
    location_string: "12:00 2000ft",
    images: [{ thumbnail_url: "https://example.com/temple.jpg", gallery_ref: null }],
    url: "https://example.com/temple",
    contact_email: null,
  },
  {
    uid: "art-2",
    name: "Metal Lotus",
    artist: "Steel Dreams",
    description: "Giant lotus flower made of recycled steel",
    year: 2026,
    location: null,
    location_string: null,
    images: [],
    url: null,
    contact_email: null,
  },
  {
    uid: "art-3",
    name: "Aurora Borealis",
    artist: "Light Collective",
    description: "LED light installation simulating the northern lights",
    year: 2026,
    location: null,
    location_string: null,
    images: [{ thumbnail_url: "https://example.com/aurora.jpg", gallery_ref: null }],
    url: null,
    contact_email: null,
  },
];

describe("GET /api/member/playa/art", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.BURNING_MAN_API_KEY = "test-api-key";
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      error: null,
    });
    vi.mocked(fetchPlayaArt).mockResolvedValue(sampleArt);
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

  it("filters art by search query", async () => {
    const res = await GET(makeRequest({ q: "lotus" }));
    const body = await res.json();
    expect(body.art).toHaveLength(1);
    expect(body.art[0].name).toBe("Metal Lotus");
  });

  it("searches by artist name", async () => {
    const res = await GET(makeRequest({ q: "light collective" }));
    const body = await res.json();
    expect(body.art).toHaveLength(1);
    expect(body.art[0].name).toBe("Aurora Borealis");
  });

  it("sorts art alphabetically", async () => {
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.art.map((a: { name: string }) => a.name)).toEqual(["Aurora Borealis", "Burning Temple", "Metal Lotus"]);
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

  it("returns an empty list (200) when the API returns no art", async () => {
    vi.mocked(fetchPlayaArt).mockResolvedValue([]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(0);
  });

  it("returns 503 when no data and the API key is not configured", async () => {
    delete process.env.BURNING_MAN_API_KEY;
    vi.mocked(fetchPlayaArt).mockResolvedValue([]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(503);
  });

  it("returns 500 when the data source throws", async () => {
    vi.mocked(fetchPlayaArt).mockRejectedValue(new Error("boom"));
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch playa art");
  });
});
