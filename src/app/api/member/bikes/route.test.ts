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
const { GET, POST } = await import("./route");

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/bikes", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/bikes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

// Helpers to build mock Supabase chain
function chainResult(data: unknown, error: unknown = null) {
  const terminal = { data, error };
  // Support .single(), .maybeSingle(), and direct result
  return {
    ...terminal,
    single: () => terminal,
    maybeSingle: () => terminal,
    eq: () => chainResult(data, error),
    not: () => chainResult(data, error),
    order: () => terminal,
    select: () => chainResult(data, error),
  };
}

const bikeTypes = [
  {
    id: "type-1",
    name: "Standard",
    description: "Basic cruiser",
    daily_rate: 0,
    deposit_amount: 50,
    is_active: true,
  },
];

describe("GET /api/member/bikes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns bike types, no rental, and waiver status", async () => {
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // bike_types
        return chainResult(bikeTypes);
      }
      if (idx === 1) {
        // bike_rentals (no active rental)
        return chainResult(null);
      }
      if (idx === 2) {
        // documents (waiver doc)
        return chainResult({ id: "waiver-1" });
      }
      if (idx === 3) {
        // document_signatures (signed)
        return chainResult({ id: "sig-1" });
      }
      return chainResult(null);
    });

    const supabase = { from: mockFrom };
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: supabase as any,
      error: null,
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.bikeTypes).toHaveLength(1);
    expect(body.bikeTypes[0].name).toBe("Standard");
    expect(body.currentRental).toBeNull();
    expect(body.hasSignedWaiver).toBe(true);
  });
});

describe("POST /api/member/bikes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 409 when user already has active rental", async () => {
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) {
        // bike_types
        return chainResult({ deposit_amount: 50 });
      }
      if (idx === 1) {
        // existing rental check — found one
        return chainResult({ id: "rental-1" });
      }
      return chainResult(null);
    });

    const supabase = { from: mockFrom };
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: supabase as any,
      error: null,
    });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("already have an active");
  });

  it("creates reservation with pending_waiver when waiver not signed", async () => {
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) return chainResult({ deposit_amount: 50 }); // bike_types
      if (idx === 1) return chainResult(null); // no active rental
      if (idx === 2) return chainResult({ id: "waiver-1" }); // waiver doc
      if (idx === 3) return chainResult(null); // no signature
      if (idx === 4) {
        // insert rental — route calls .insert().select().single()
        return {
          insert: () => ({
            select: () => ({
              single: () => ({ data: { id: "new-rental-1", status: "pending_waiver" }, error: null }),
            }),
          }),
        };
      }
      return chainResult(null);
    });

    const supabase = { from: mockFrom };
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: supabase as any,
      error: null,
    });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("pending_waiver");
    expect(body.waiverSigned).toBe(false);
  });

  it("creates reservation with pending_payment when waiver is signed", async () => {
    let callIndex = 0;
    mockFrom.mockImplementation(() => {
      const idx = callIndex++;
      if (idx === 0) return chainResult({ deposit_amount: 75 }); // bike_types
      if (idx === 1) return chainResult(null); // no active rental
      if (idx === 2) return chainResult({ id: "waiver-1" }); // waiver doc
      if (idx === 3) return chainResult({ id: "sig-1" }); // signed
      if (idx === 4) {
        return {
          insert: () => ({
            select: () => ({
              single: () => ({ data: { id: "new-rental-2", status: "pending_payment" }, error: null }),
            }),
          }),
        };
      }
      return chainResult(null);
    });

    const supabase = { from: mockFrom };
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: supabase as any,
      error: null,
    });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("pending_payment");
    expect(body.waiverSigned).toBe(true);
  });
});
