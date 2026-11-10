import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

// --- Mocks ---

vi.mock("@/lib/api/auth", () => ({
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
}));

/**
 * Build a fully-chainable Supabase query mock.
 * Every property access returns a function that returns the same proxy.
 * `.range()` resolves immediately; non-range chains resolve when awaited.
 */
type QueryResult = { data: unknown[] | null; count?: number | null; error?: unknown };

let queryResult: QueryResult;
/** Arguments passed to `.or()`, so search-filter escaping is assertable. */
let orCalls: unknown[][];

function makeChainableQuery(): unknown {
  const resolve = () => ({
    data: queryResult.data,
    count: queryResult.count ?? queryResult.data?.length ?? 0,
    error: queryResult.error ?? null,
  });

  // biome-ignore lint/suspicious/noExplicitAny: test mock proxy
  const handler: ProxyHandler<any> = {
    get: (_target, prop: string) => {
      if (prop === "then") return undefined;
      if (prop === "range") {
        return (..._args: unknown[]) => Promise.resolve(resolve());
      }
      return (...args: unknown[]) => {
        if (prop === "or") orCalls.push(args);
        return new Proxy({}, handler);
      };
    },
  };

  return new Proxy({}, handler);
}

const mockFrom = vi.fn();

vi.mock("@/lib/supabase/bm-client", () => ({
  createBmClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

vi.mock("@/lib/supabase/bm-helpers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/supabase/bm-helpers")>("@/lib/supabase/bm-helpers");
  return {
    ...actual,
    getCurrentBmYear: vi.fn().mockResolvedValue(2026),
  };
});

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

const sampleArtRows = [
  {
    uid: "art-uid-1",
    name: "Aurora Borealis",
    artist: "Light Collective",
    description: "LED light installation simulating the northern lights",
    location_string: "3:30 & Esplanade",
    gps_latitude: 40.786,
    gps_longitude: -119.206,
    image_url: "https://example.com/aurora.jpg",
    donation_link: null,
    url: null,
  },
  {
    uid: "art-uid-2",
    name: "Burning Temple",
    artist: "Temple Crew",
    description: "A sacred space for reflection",
    location_string: "12:00 2000ft",
    gps_latitude: 40.787,
    gps_longitude: -119.207,
    image_url: "https://example.com/temple.jpg",
    donation_link: "https://donate.example.com",
    url: "https://example.com/temple",
  },
  {
    uid: "art-uid-3",
    name: "Metal Lotus",
    artist: "Steel Dreams",
    description: "Giant lotus flower made of recycled steel",
    location_string: null,
    gps_latitude: null,
    gps_longitude: null,
    image_url: null,
    donation_link: null,
    url: null,
  },
];

describe("GET /api/member/playa/art", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    orCalls = [];

    const mod = await import("./route");
    GET = mod.GET;

    const authMod = await import("@/lib/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });
  });

  it("returns 401 if not authenticated", async () => {
    const authMod = await import("@/lib/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns paginated art installations from Supabase", async () => {
    queryResult = { data: sampleArtRows, count: 3 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(3);
    expect(body.pagination.totalCount).toBe(3);
    expect(body.pagination.page).toBe(1);
    expect(body.pagination.pageSize).toBe(60);
  });

  it("returns camelCase response fields mapped from Supabase rows", async () => {
    queryResult = { data: [sampleArtRows[1]], count: 1 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest());
    const body = await res.json();
    const temple = body.art[0];
    expect(temple.uid).toBe("art-uid-2");
    expect(temple.locationString).toBe("12:00 2000ft");
    expect(temple.gpsLatitude).toBe(40.787);
    expect(temple.imageUrl).toBe("https://example.com/temple.jpg");
    expect(temple.donationLink).toBe("https://donate.example.com");
    // Should NOT have snake_case fields
    expect(temple).not.toHaveProperty("location_string");
    expect(temple).not.toHaveProperty("image_url");
  });

  it("returns null for missing optional fields", async () => {
    queryResult = { data: [sampleArtRows[2]], count: 1 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest());
    const body = await res.json();
    const lotus = body.art[0];
    expect(lotus.imageUrl).toBeNull();
    expect(lotus.locationString).toBeNull();
    expect(lotus.gpsLatitude).toBeNull();
  });

  it("returns 500 when Supabase query fails", async () => {
    queryResult = { data: null, error: { message: "DB error" } };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
  });

  it("queries bm_art table with year filter", async () => {
    queryResult = { data: [], count: 0 };
    mockFrom.mockReturnValue(makeChainableQuery());

    await GET(makeRequest());
    expect(mockFrom).toHaveBeenCalledWith("bm_art");
  });

  it("respects custom pageSize query param", async () => {
    queryResult = { data: sampleArtRows, count: 3 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest({ pageSize: "10" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination.pageSize).toBe(10);
  });

  it("clamps pageSize to 100 maximum", async () => {
    queryResult = { data: [], count: 0 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest({ pageSize: "999" }));
    const body = await res.json();
    expect(body.pagination.pageSize).toBe(100);
  });

  it("falls back to default pageSize for invalid values", async () => {
    queryResult = { data: [], count: 0 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest({ pageSize: "abc" }));
    const body = await res.json();
    expect(body.pagination.pageSize).toBe(60);
  });

  it("handles NaN page param gracefully", async () => {
    queryResult = { data: [], count: 0 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest({ page: "abc" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination.page).toBe(1);
  });

  it("applies search filter when q param is provided", async () => {
    queryResult = { data: [sampleArtRows[0]], count: 1 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest({ q: "aurora" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toHaveLength(1);
    expect(body.art[0].uid).toBe("art-uid-1");
    expect(orCalls[0][0]).toBe('name.ilike."%aurora%",artist.ilike."%aurora%",description.ilike."%aurora%"');
  });

  it("quotes punctuation instead of stripping it from the search term", async () => {
    // The old defence deleted `,().'"\\` outright, so searching for a real
    // title like "O'Brien's (Fire), Vol. 2" silently searched for something
    // else. Quoting keeps the user's text intact and still can't break the
    // filter tree.
    queryResult = { data: [], count: 0 };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest({ q: "o'brien's (fire), vol. 2" }));

    expect(res.status).toBe(200);
    expect(orCalls[0][0]).toBe(
      "name.ilike.\"%o'brien's (fire), vol. 2%\",artist.ilike.\"%o'brien's (fire), vol. 2%\",description.ilike.\"%o'brien's (fire), vol. 2%\"",
    );
  });

  it("returns 500 when getCurrentBmYear throws", async () => {
    const bmHelpers = await import("@/lib/supabase/bm-helpers");
    vi.mocked(bmHelpers.getCurrentBmYear).mockRejectedValueOnce(new Error("BM API down"));

    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Failed to fetch playa art");
  });

  // --- Branch coverage: line 35 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error (line 35 || branch)", async () => {
    const authMod = await import("@/lib/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 37 `authorization?.substring(7) ?? ""` right side (no header) ---
  it("uses empty token when Authorization header is absent (line 37 ?? branch)", async () => {
    queryResult = { data: [], count: 0 };
    mockFrom.mockReturnValue(makeChainableQuery());

    // Make request WITHOUT auth header — user is still authenticated via mocked getAuthenticatedUser
    const req = new Request("http://localhost/api/member/playa/art", {
      method: "GET",
      // no Authorization header
    }) as unknown as NextRequest;

    const res = await GET(req);
    expect(res.status).toBe(200);
  });

  // --- Branch coverage: line 72 `data ?? []` right side (null data, no dbError) ---
  it("returns empty art array when Supabase returns null data with no error (line 72 ?? branch)", async () => {
    queryResult = { data: null, count: 5, error: null };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.art).toEqual([]);
  });

  // --- Branch coverage: line 85 `count ?? 0` right side (null count) ---
  it("returns totalCount=0 when Supabase count is null (line 85 ?? branch)", async () => {
    queryResult = { data: [], count: null };
    mockFrom.mockReturnValue(makeChainableQuery());

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination.totalCount).toBe(0);
  });
});
