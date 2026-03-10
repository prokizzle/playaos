import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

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

const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();
const mockUpdateChain = vi.fn();
const mockDeleteChain = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: (...args: unknown[]) => mockSelectChain(...args),
    insert: (...args: unknown[]) => mockInsertChain(...args),
    update: (...args: unknown[]) => mockUpdateChain(...args),
    delete: (...args: unknown[]) => mockDeleteChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");

function mockAuth(userId = "user-1") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: userId,
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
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

/**
 * Builds a thenable fluent Drizzle select chain.
 * Each method returns a new chain that can be awaited (resolving to `data`).
 */
function buildSelectChain(data: unknown) {
  const handler: ProxyHandler<object> = {
    get(_target, prop) {
      if (prop === "then") {
        return (resolve: (v: unknown) => void) => resolve(data);
      }
      return () => new Proxy({}, handler);
    },
  };
  return new Proxy({}, handler);
}

const { GET } = await import("./route");

// ─── GET /api/member/rideshare ────────────────────────────────────────────

describe("GET /api/member/rideshare", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });
    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(401);
  });

  it("returns offers and requests", async () => {
    mockAuth();

    const offersData = [
      {
        id: "offer-1",
        driverId: "user-1",
        driverName: "Alice",
        driverPhoto: null,
        departureCity: "SF",
        departureState: "CA",
        departureDate: "2026-08-20",
        departureTime: "08:00",
        destination: "Black Rock City",
        seatsAvailable: 2,
        seatsTotal: 4,
        cargoSpace: "large",
        vehicleDescription: "SUV",
        hasVehiclePass: true,
        notes: null,
      },
    ];

    let callCount = 0;
    mockSelectChain.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return buildSelectChain(offersData);
      }
      return buildSelectChain([]);
    });

    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.offers).toHaveLength(1);
    expect(body.offers[0].departureCity).toBe("SF");
    expect(body.offers[0].isOwner).toBe(true);
    expect(body.requests).toHaveLength(0);
  });

  it("falls back to 'Unknown' for null driver/passenger names and handles isOwner false", async () => {
    mockAuth();

    const offersData = [
      {
        id: "offer-2",
        driverId: "other-user",
        driverName: null,
        driverPhoto: "photo.jpg",
        departureCity: "Reno",
        departureState: "NV",
        departureDate: "2026-08-21",
        departureTime: "10:00",
        destination: "BRC",
        seatsAvailable: 1,
        seatsTotal: 2,
        cargoSpace: null,
        vehicleDescription: null,
        hasVehiclePass: false,
        notes: "test",
      },
    ];

    const requestsData = [
      {
        id: "req-1",
        passengerId: "other-user-2",
        passengerName: null,
        passengerPhoto: null,
        pickupCity: "LA",
        pickupState: "CA",
        preferredDate: "2026-08-19",
        flexibleDates: true,
        passengersCount: 2,
        cargoNeeds: "small",
        notes: null,
      },
    ];

    let callCount = 0;
    mockSelectChain.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return buildSelectChain(offersData);
      }
      return buildSelectChain(requestsData);
    });

    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(200);
    const body = await res.json();

    // Offer: null driverName → "Unknown", isOwner false (different driverId)
    expect(body.offers[0].driverName).toBe("Unknown");
    expect(body.offers[0].driverPhoto).toBe("photo.jpg");
    expect(body.offers[0].isOwner).toBe(false);

    // Request: null passengerName → "Unknown", null photo stays null, isOwner false
    expect(body.requests[0].passengerName).toBe("Unknown");
    expect(body.requests[0].passengerPhoto).toBeNull();
    expect(body.requests[0].isOwner).toBe(false);
  });

  it("returns 401 when user is null and error is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null });
    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 when db throws", async () => {
    mockAuth();
    mockSelectChain.mockImplementation(() => {
      throw new Error("DB error");
    });

    const res = await GET(makeRequest("/api/member/rideshare"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch rideshare data");
  });
});

// ─── POST /api/member/rideshare/offer ─────────────────────────────────────

describe("POST /api/member/rideshare/offer", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates ride offer", async () => {
    mockAuth();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-offer-1" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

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
    mockAuth();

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
    mockAuth();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-req-1" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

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
    mockAuth();

    const returningMock = vi.fn().mockResolvedValue([{ id: "passenger-1" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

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
    mockAuth();

    const returningMock = vi.fn().mockRejectedValue(new Error("23505: duplicate key value violates unique constraint"));
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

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
    mockAuth();

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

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
    mockAuth();

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const { DELETE } = await import("./request/[id]/route");
    const res = await DELETE(makeRequest("/api/member/rideshare/request/req-1", "DELETE"), {
      params: Promise.resolve({ id: "req-1" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cancelled).toBe(true);
  });
});
