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

const mockFindManyBikeTypes = vi.fn();
const mockFindFirstDocument = vi.fn();
const mockFindFirstDocumentSignature = vi.fn();
const mockFindFirstBikeType = vi.fn();
const mockFindFirstBikeRental = vi.fn();
const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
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
});
