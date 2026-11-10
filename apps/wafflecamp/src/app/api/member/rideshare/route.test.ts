import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

// --- Mocks ---

const mockFrom = vi.fn();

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

const { getAuthenticatedUser } = await import("@/lib/api/auth");

function chainResult(data: unknown, error: unknown = null) {
  const terminal = { data, error };
  return {
    ...terminal,
    single: () => terminal,
    maybeSingle: () => terminal,
    eq: () => chainResult(data, error),
    not: () => chainResult(data, error),
    order: () => terminal,
    select: () => chainResult(data, error),
    insert: () => chainResult(data, error),
    update: () => chainResult(data, error),
    delete: () => chainResult(data, error),
  };
}

function mockAuthWith(supabaseOverrides?: Record<string, unknown>) {
  const supabase = { from: mockFrom, ...supabaseOverrides };
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: supabase as any,
    error: null,
  });
}

function makeRequest(url: string, method = "GET", body?: Record<string, unknown>): NextRequest {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
  };
  if (body) init.body = JSON.stringify(body);
  return new Request(`http://localhost${url}`, init) as unknown as NextRequest;
}

// ─── GET /api/member/rideshare ────────────────────────────────────────────

describe("GET /api/member/rideshare", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const { GET } = await import("./route");
    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(401);
  });

  it("returns 500 when database query fails", async () => {
    mockFrom.mockImplementation(() => chainResult(null, { message: "DB error" }));
    mockAuthWith();

    const { GET } = await import("./route");
    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Failed to fetch rideshare data");
  });

  it("returns offers and requests", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      if (i === 0) {
        return chainResult([
          {
            id: "offer-1",
            driver_id: "user-1",
            driver: { name: "Alice", profile_photo_path: null },
            departure_city: "SF",
            departure_state: "CA",
            departure_date: "2026-08-20",
            departure_time: "08:00",
            destination: "Black Rock City",
            seats_available: 2,
            seats_total: 4,
            cargo_space: "large",
            vehicle_description: "SUV",
            has_vehicle_pass: true,
            notes: null,
          },
        ]);
      }
      return chainResult([]);
    });
    mockAuthWith();

    const { GET } = await import("./route");
    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.offers).toHaveLength(1);
    expect(body.offers[0].departureCity).toBe("SF");
    expect(body.offers[0].isOwner).toBe(true);
    expect(body.requests).toHaveLength(0);
  });

  it("handles null data with no error for both offers and requests (lines 38/57 ?? [] right branches)", async () => {
    // data: null, error: null — no error thrown, but data is null so ?? [] fires
    mockFrom.mockImplementation(() => chainResult(null, null));
    mockAuthWith();

    const { GET } = await import("./route");
    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.offers).toEqual([]);
    expect(body.requests).toEqual([]);
  });
});

// ─── POST /api/member/rideshare/offer ─────────────────────────────────────

describe("POST /api/member/rideshare/offer", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates ride offer", async () => {
    mockFrom.mockImplementation(() => ({
      insert: () => ({
        select: () => ({
          single: () => ({ data: { id: "new-offer-1" }, error: null }),
        }),
      }),
    }));
    mockAuthWith();

    const { POST } = await import("./offer/route");
    const res = await POST(
      makeRequest("/api/member/rideshare/offer", "POST", {
        departureCity: "San Francisco",
        departureDate: "2026-08-20",
        seatsAvailable: 2,
        seatsTotal: 4,
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("new-offer-1");
  });

  it("returns 400 for missing departure city", async () => {
    mockAuthWith();

    const { POST } = await import("./offer/route");
    const res = await POST(
      makeRequest("/api/member/rideshare/offer", "POST", {
        departureDate: "2026-08-20",
        seatsAvailable: 2,
        seatsTotal: 4,
      }),
    );
    expect(res.status).toBe(400);
  });
});

// ─── POST /api/member/rideshare/request ───────────────────────────────────

describe("POST /api/member/rideshare/request", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates ride request", async () => {
    mockFrom.mockImplementation(() => ({
      insert: () => ({
        select: () => ({
          single: () => ({ data: { id: "new-req-1" }, error: null }),
        }),
      }),
    }));
    mockAuthWith();

    const { POST } = await import("./request/route");
    const res = await POST(
      makeRequest("/api/member/rideshare/request", "POST", {
        pickupCity: "Reno",
        passengersCount: 1,
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("new-req-1");
  });
});

// ─── POST /api/member/rideshare/join ──────────────────────────────────────

describe("POST /api/member/rideshare/join", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const { POST } = await import("./join/route");
    const res = await POST(
      makeRequest("/api/member/rideshare/join", "POST", { offerId: "550e8400-e29b-41d4-a716-446655440000" }),
    );
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid offerId", async () => {
    mockAuthWith();
    const { POST } = await import("./join/route");
    const res = await POST(makeRequest("/api/member/rideshare/join", "POST", { offerId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("returns 500 for non-duplicate insert error", async () => {
    mockFrom.mockImplementation(() => ({
      insert: () => ({
        select: () => ({
          single: () => ({ data: null, error: { code: "42501", message: "permission denied" } }),
        }),
      }),
    }));
    mockAuthWith();

    const { POST } = await import("./join/route");
    const res = await POST(
      makeRequest("/api/member/rideshare/join", "POST", { offerId: "550e8400-e29b-41d4-a716-446655440000" }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to join ride");
  });

  it("returns 500 from catch block when insert throws", async () => {
    mockFrom.mockImplementation(() => ({
      insert: () => {
        throw new Error("Unexpected DB error");
      },
    }));
    mockAuthWith();

    const { POST } = await import("./join/route");
    const res = await POST(
      makeRequest("/api/member/rideshare/join", "POST", { offerId: "550e8400-e29b-41d4-a716-446655440000" }),
    );
    expect(res.status).toBe(500);
  });

  it("joins ride offer", async () => {
    mockFrom.mockImplementation(() => ({
      insert: () => ({
        select: () => ({
          single: () => ({ data: { id: "passenger-1" }, error: null }),
        }),
      }),
    }));
    mockAuthWith();

    const { POST } = await import("./join/route");
    const res = await POST(
      makeRequest("/api/member/rideshare/join", "POST", {
        offerId: "550e8400-e29b-41d4-a716-446655440000",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("pending");
  });

  it("returns 409 for duplicate join request", async () => {
    mockFrom.mockImplementation(() => ({
      insert: () => ({
        select: () => ({
          single: () => ({ data: null, error: { code: "23505", message: "duplicate" } }),
        }),
      }),
    }));
    mockAuthWith();

    const { POST } = await import("./join/route");
    const res = await POST(
      makeRequest("/api/member/rideshare/join", "POST", {
        offerId: "550e8400-e29b-41d4-a716-446655440000",
      }),
    );
    expect(res.status).toBe(409);
  });
});

// ─── DELETE /api/member/rideshare/offer/:id ──────────────────────────────

describe("DELETE /api/member/rideshare/offer/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("cancels ride offer", async () => {
    mockFrom.mockImplementation(() => chainResult(null));
    mockAuthWith();

    const { DELETE } = await import("./offer/[id]/route");
    const res = await DELETE(makeRequest("/api/member/rideshare/offer/offer-1", "DELETE"), {
      params: Promise.resolve({ id: "offer-1" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cancelled).toBe(true);
  });
});

// ─── DELETE /api/member/rideshare/request/:id ────────────────────────────

describe("DELETE /api/member/rideshare/request/:id", () => {
  beforeEach(() => vi.clearAllMocks());

  it("cancels ride request", async () => {
    mockFrom.mockImplementation(() => chainResult(null));
    mockAuthWith();

    const { DELETE } = await import("./request/[id]/route");
    const res = await DELETE(makeRequest("/api/member/rideshare/request/req-1", "DELETE"), {
      params: Promise.resolve({ id: "req-1" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cancelled).toBe(true);
  });
});

// ─── GET branch coverage ──────────────────────────────────────────────────

describe("GET /api/member/rideshare – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 with 'Unauthorized' when user is null and the error is empty (line 14 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const { GET } = await import("./route");
    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 when requestsRes fails but offersRes succeeds (line 36 if branch)", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      if (i === 0) {
        // offersRes — success
        return chainResult([]);
      }
      // requestsRes — error
      return chainResult(null, { message: "requests DB error" });
    });
    mockAuthWith();

    const { GET } = await import("./route");
    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(500);
  });

  it("uses 'Unknown' fallback when driver is null (lines 57 ?? branch)", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      if (i === 0) {
        return chainResult([
          {
            id: "offer-2",
            driver_id: "user-other",
            driver: null, // null driver → name ?? "Unknown"
            departure_city: "LA",
            departure_state: "CA",
            departure_date: "2026-08-21",
            departure_time: "10:00",
            destination: "Black Rock City",
            seats_available: 1,
            seats_total: 2,
            cargo_space: null,
            vehicle_description: null,
            has_vehicle_pass: false,
            notes: null,
          },
        ]);
      }
      return chainResult([]);
    });
    mockAuthWith();

    const { GET } = await import("./route");
    const res = await GET(makeRequest("/api/member/rideshare"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.offers[0].driverName).toBe("Unknown");
    expect(body.offers[0].driverPhoto).toBeNull();
  });

  it("uses 'Unknown' fallback when passenger is null (lines 60-61 ?? branch)", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      if (i === 0) {
        // offersRes — empty
        return chainResult([]);
      }
      // requestsRes — request with null passenger
      return chainResult([
        {
          id: "req-2",
          passenger_id: "user-other",
          passenger: null,
          pickup_city: "Reno",
          pickup_state: "NV",
          preferred_date: "2026-08-22",
          flexible_dates: true,
          passengers_count: 1,
          cargo_needs: null,
          notes: null,
        },
      ]);
    });
    mockAuthWith();

    const { GET } = await import("./route");
    const res = await GET(makeRequest("/api/member/rideshare"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.requests[0].passengerName).toBe("Unknown");
    expect(body.requests[0].passengerPhoto).toBeNull();
  });
});
