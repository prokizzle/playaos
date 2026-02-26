import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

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
