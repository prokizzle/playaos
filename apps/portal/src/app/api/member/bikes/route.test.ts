import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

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

vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveCampYear: vi.fn().mockResolvedValue(2026) }));

const mockFindManyBikeTypes = vi.fn();
const mockFindFirstDocument = vi.fn();
const mockFindFirstDocumentSignature = vi.fn();
const mockFindFirstBikeType = vi.fn();
const mockFindFirstBikeRental = vi.fn();
const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      bikeTypes: {
        findMany: (...args: unknown[]) => mockFindManyBikeTypes(...args),
        findFirst: (...args: unknown[]) => mockFindFirstBikeType(...args),
      },
      documents: { findFirst: (...args: unknown[]) => mockFindFirstDocument(...args) },
      documentSignatures: { findFirst: (...args: unknown[]) => mockFindFirstDocumentSignature(...args) },
      bikeRentals: { findFirst: (...args: unknown[]) => mockFindFirstBikeRental(...args) },
    },
    select: (...args: unknown[]) => mockSelectChain(...args),
    insert: (...args: unknown[]) => mockInsertChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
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

function mockMemberAuth(userId = "user-1") {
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

const bikeTypes = [
  {
    id: "type-1",
    name: "Standard",
    description: "Basic cruiser",
    dailyRate: 0,
    depositAmount: 50,
    isActive: true,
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
    mockMemberAuth();
    mockFindManyBikeTypes.mockResolvedValue(bikeTypes);
    mockFindFirstDocument.mockResolvedValue({ id: "waiver-1", documentType: "bike_waiver", isActive: true });
    mockFindFirstDocumentSignature.mockResolvedValue({ id: "sig-1" });

    // Mock the .select().from().leftJoin().where().limit() chain for rental query
    const limitMock = vi.fn().mockResolvedValue([]);
    const whereMock = vi.fn(() => ({ limit: limitMock }));
    const leftJoinMock2 = vi.fn(() => ({ where: whereMock }));
    const leftJoinMock1 = vi.fn(() => ({ leftJoin: leftJoinMock2 }));
    const fromMock = vi.fn(() => ({ leftJoin: leftJoinMock1 }));
    mockSelectChain.mockReturnValue({ from: fromMock });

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
    mockMemberAuth();
    mockFindFirstBikeType.mockResolvedValue({ depositAmount: 50 });
    mockFindFirstBikeRental.mockResolvedValue({ id: "rental-1" });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("already have an active");
  });

  it("creates reservation with pending_waiver when waiver not signed", async () => {
    mockMemberAuth();
    mockFindFirstBikeType.mockResolvedValue({ depositAmount: 50 });
    mockFindFirstBikeRental.mockResolvedValue(null);
    mockFindFirstDocument.mockResolvedValue({ id: "waiver-1" });
    mockFindFirstDocumentSignature.mockResolvedValue(null);

    // Mock insert().values().returning()
    const returningMock = vi.fn().mockResolvedValue([{ id: "new-rental-1", status: "pending_waiver" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("pending_waiver");
    expect(body.waiverSigned).toBe(false);
  });

  it("creates reservation with pending_payment when waiver is signed", async () => {
    mockMemberAuth();
    mockFindFirstBikeType.mockResolvedValue({ depositAmount: 75 });
    mockFindFirstBikeRental.mockResolvedValue(null);
    mockFindFirstDocument.mockResolvedValue({ id: "waiver-1" });
    mockFindFirstDocumentSignature.mockResolvedValue({ id: "sig-1" });

    // Mock insert().values().returning()
    const returningMock = vi.fn().mockResolvedValue([{ id: "new-rental-2", status: "pending_payment" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("pending_payment");
    expect(body.waiverSigned).toBe(true);
  });

  it("returns 401 with 'Unauthorized' when user is null and error is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 400 for invalid body", async () => {
    mockMemberAuth();
    const res = await POST(makePostRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 400 for invalid UUID format", async () => {
    mockMemberAuth();
    const res = await POST(makePostRequest({ bikeTypeId: "not-a-uuid" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Invalid bike type ID");
  });

  it("returns 404 when bike type not found", async () => {
    mockMemberAuth();
    mockFindFirstBikeType.mockResolvedValue(null);

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toContain("Bike type not found");
  });

  it("creates reservation without waiver doc (no waiver required)", async () => {
    mockMemberAuth();
    mockFindFirstBikeType.mockResolvedValue({ depositAmount: 50 });
    mockFindFirstBikeRental.mockResolvedValue(null);
    mockFindFirstDocument.mockResolvedValue(null);

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-rental-3", status: "pending_waiver" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.waiverSigned).toBe(false);
  });

  it("returns 500 when db throws", async () => {
    mockMemberAuth();
    mockFindFirstBikeType.mockRejectedValue(new Error("DB failure"));

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to reserve bike");
  });
});

// =============================================================================
// Additional GET branch coverage
// =============================================================================

describe("GET /api/member/bikes — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 with 'Unauthorized' when user is null and error is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns hasSignedWaiver false when no waiver doc exists", async () => {
    mockMemberAuth();
    mockFindManyBikeTypes.mockResolvedValue(bikeTypes);
    mockFindFirstDocument.mockResolvedValue(null);

    const limitMock = vi.fn().mockResolvedValue([]);
    const whereMock = vi.fn(() => ({ limit: limitMock }));
    const leftJoinMock2 = vi.fn(() => ({ where: whereMock }));
    const leftJoinMock1 = vi.fn(() => ({ leftJoin: leftJoinMock2 }));
    const fromMock = vi.fn(() => ({ leftJoin: leftJoinMock1 }));
    mockSelectChain.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasSignedWaiver).toBe(false);
  });

  it("returns hasSignedWaiver false when waiver exists but not signed", async () => {
    mockMemberAuth();
    mockFindManyBikeTypes.mockResolvedValue(bikeTypes);
    mockFindFirstDocument.mockResolvedValue({ id: "waiver-1", documentType: "bike_waiver", isActive: true });
    mockFindFirstDocumentSignature.mockResolvedValue(null);

    const limitMock = vi.fn().mockResolvedValue([]);
    const whereMock = vi.fn(() => ({ limit: limitMock }));
    const leftJoinMock2 = vi.fn(() => ({ where: whereMock }));
    const leftJoinMock1 = vi.fn(() => ({ leftJoin: leftJoinMock2 }));
    const fromMock = vi.fn(() => ({ leftJoin: leftJoinMock1 }));
    mockSelectChain.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasSignedWaiver).toBe(false);
  });

  it("returns currentRental when rental exists with null fields", async () => {
    mockMemberAuth();
    mockFindManyBikeTypes.mockResolvedValue(bikeTypes);
    mockFindFirstDocument.mockResolvedValue(null);

    const rentalData = [
      {
        id: "rental-1",
        status: "checked_out",
        depositAmount: 50,
        depositPaid: true,
        checkedOutAt: "2026-02-08T10:00:00Z",
        bikeTypeName: null,
        inventoryBikeId: null,
      },
    ];

    const limitMock = vi.fn().mockResolvedValue(rentalData);
    const whereMock = vi.fn(() => ({ limit: limitMock }));
    const leftJoinMock2 = vi.fn(() => ({ where: whereMock }));
    const leftJoinMock1 = vi.fn(() => ({ leftJoin: leftJoinMock2 }));
    const fromMock = vi.fn(() => ({ leftJoin: leftJoinMock1 }));
    mockSelectChain.mockReturnValue({ from: fromMock });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.currentRental).not.toBeNull();
    expect(body.currentRental.bikeTypeName).toBeNull();
    expect(body.currentRental.bikeId).toBeNull();
  });

  it("returns 500 when db throws", async () => {
    mockMemberAuth();
    mockFindManyBikeTypes.mockRejectedValue(new Error("DB failure"));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch bike data");
  });
});
