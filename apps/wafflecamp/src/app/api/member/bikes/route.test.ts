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
        // bike_inventory (available bikes)
        return chainResult([{ type_id: "type-1" }, { type_id: "type-1" }]);
      }
      if (idx === 3) {
        // documents (waiver doc)
        return chainResult({ id: "waiver-1" });
      }
      if (idx === 4) {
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
    expect(body.bikeTypes[0].available).toBe(2);
    expect(body.rental).toBeNull();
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

// ---------------------------------------------------------------------------
// Branch coverage tests
// ---------------------------------------------------------------------------

describe("GET /api/member/bikes – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  function mockAuthWith(responses: Array<{ data: unknown; error: unknown }>) {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const r = responses[idx++] ?? { data: null, error: null };
      return {
        data: r.data,
        error: r.error,
        single: () => r,
        maybeSingle: () => r,
        eq: () => chainResult(r.data, r.error),
        not: () => chainResult(r.data, r.error),
        order: () => r,
        select: () => chainResult(r.data, r.error),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
  }

  it("returns 401 with 'Unauthorized' when user is null and error is null (line 20 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null, supabase: null });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 when rentalRes fails but typesRes succeeds (line 40 if branch)", async () => {
    mockAuthWith([
      { data: bikeTypes, error: null }, // typesRes OK
      { data: null, error: { message: "rental DB error" } }, // rentalRes fails
      { data: [], error: null },
      { data: null, error: null },
    ]);
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });

  it("returns 500 when inventoryRes fails (line 41 if branch)", async () => {
    mockAuthWith([
      { data: bikeTypes, error: null }, // typesRes OK
      { data: null, error: null }, // rentalRes OK
      { data: null, error: { message: "inventory DB error" } }, // inventoryRes fails
      { data: null, error: null },
    ]);
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });

  it("returns 500 when waiverDocRes fails (line 42 if branch)", async () => {
    mockAuthWith([
      { data: bikeTypes, error: null },
      { data: null, error: null },
      { data: [], error: null },
      { data: null, error: { message: "waiver DB error" } }, // waiverDocRes fails
    ]);
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });

  it("uses 0 when bike type has no inventory (line 67 ?? 0 branch)", async () => {
    // bikeTypes has "type-99" but inventory has "type-1" — no match → ?? 0
    const specialType = [{ id: "type-99", name: "Special", description: "Rare" }];
    mockAuthWith([
      { data: specialType, error: null }, // typesRes
      { data: null, error: null }, // rentalRes
      { data: [{ type_id: "type-1" }], error: null }, // inventory — different type_id
      { data: null, error: null }, // waiverDocRes (no waiver)
    ]);
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.bikeTypes[0].available).toBe(0); // ?? 0 was used
  });

  it("uses [] when inventoryRes.data is null (line 47 ?? [] branch)", async () => {
    mockAuthWith([
      { data: bikeTypes, error: null },
      { data: null, error: null },
      { data: null, error: null }, // inventoryRes.data = null → uses ?? []
      { data: null, error: null },
    ]);
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
  });

  it("returns rental object when rental data exists (line 70 truthy branch) with null bike/bike_type (lines 74-75)", async () => {
    const rentalWithNulls = {
      id: "rental-1",
      status: "pending_payment",
      bike_type: null, // → bike_type?.name ?? null → null
      bike: null, // → bike?.bike_id ?? null → null
    };
    mockAuthWith([
      { data: bikeTypes, error: null },
      { data: rentalWithNulls, error: null }, // rental exists
      { data: [], error: null },
      { data: null, error: null },
    ]);
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.rental).not.toBeNull();
    expect(body.rental.bikeType).toBeNull(); // ?? null exercised
    expect(body.rental.bikeNumber).toBeNull(); // ?? null exercised
  });
});

describe("POST /api/member/bikes – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  function mockPostAuth(fromImpl: () => unknown) {
    mockFrom.mockImplementation(fromImpl);
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
  }

  it("returns 401 with 'Unauthorized' when user and error are null (line 93 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: null, supabase: null });
    const res = await POST(makePostRequest({ bikeTypeId: "11111111-1111-1111-1111-111111111111" }));
    expect(res.status).toBe(401);
  });

  it("returns 404 when bikeType is not found (line 93 if branch)", async () => {
    let idx = 0;
    mockPostAuth(() => {
      const i = idx++;
      if (i === 0) {
        // bike_types.select.eq.single → not found
        return { select: () => ({ eq: () => ({ single: () => ({ data: null, error: null }) }) }) };
      }
      return chainResult(null);
    });
    const res = await POST(makePostRequest({ bikeTypeId: "11111111-1111-1111-1111-111111111111" }));
    expect(res.status).toBe(404);
  });

  it("returns 500 when rental insert fails (line 143 if branch)", async () => {
    let idx = 0;
    mockPostAuth(() => {
      const i = idx++;
      if (i === 0) {
        // bike_types — found
        return { select: () => ({ eq: () => ({ single: () => ({ data: { deposit_amount: 50 }, error: null }) }) }) };
      }
      if (i === 1) {
        // existing rental — none
        return chainResult(null);
      }
      if (i === 2) {
        // waiver doc — none
        return chainResult(null);
      }
      // bike_rentals insert — fails
      return {
        insert: () => ({
          select: () => ({
            single: () => ({ data: null, error: { message: "insert failed" } }),
          }),
        }),
      };
    });
    const res = await POST(makePostRequest({ bikeTypeId: "11111111-1111-1111-1111-111111111111" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to create reservation");
  });
});

describe("bikes route — remaining branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  function mockAuthWith(responses: Array<{ data: unknown; error: unknown }>) {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const r = responses[idx++] ?? { data: null, error: null };
      return {
        data: r.data,
        error: r.error,
        single: () => r,
        maybeSingle: () => r,
        eq: () => chainResult(r.data, r.error),
        not: () => chainResult(r.data, r.error),
        order: () => r,
        select: () => chainResult(r.data, r.error),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
  }

  // Branch 3 arm 0 (line 40): if (typesRes.error) throw typesRes.error — typesRes has error
  it("returns 500 when typesRes (bike_types query) fails (line 40 arm 0)", async () => {
    mockAuthWith([
      { data: null, error: { message: "types query failed" } }, // typesRes fails
      { data: null, error: null },
      { data: [], error: null },
      { data: null, error: null },
    ]);
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
  });

  // Branch 10 arm 1 (line 63): typesRes.data ?? [] — data is null
  it("uses empty array when typesRes.data is null (line 63 arm 1)", async () => {
    mockAuthWith([
      { data: null, error: null }, // typesRes.data is null → ?? [] fires
      { data: null, error: null }, // rentalRes
      { data: [], error: null }, // inventoryRes
      { data: null, error: null }, // waiverDocRes
    ]);
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.bikeTypes).toEqual([]);
  });

  // Branch 18 arm 0 (line 101): if (!validated.success) — invalid POST body
  it("returns 400 when POST body has invalid bikeTypeId (line 101 arm 0)", async () => {
    mockAuthWith([]);
    const res = await POST(makePostRequest({ bikeTypeId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });
});
