import type { NextRequest } from "next/server";

import type { AuthenticatedUserResult } from "@playa-os/portal-infra/api/auth";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Off-contract auth result: the route must still answer 401 if the helper ever returns neither a user nor an error. */
const NO_USER_NO_ERROR = { user: null, error: null } as unknown as AuthenticatedUserResult;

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

// The request's event scope (ADR-132): an event, or the configured year's annual rentals. Never the clock.
const mockScope = vi.fn();
const mockRefusedForArchived = vi.fn();
vi.mock("@/lib/member-api-scope", () => ({
  getMemberApiEventScope: (...args: unknown[]) => mockScope(...args),
  isRefusedForArchivedEvent: (...args: unknown[]) => mockRefusedForArchived(...args),
}));
vi.mock("@/lib/request-event-scope", () => ({
  apiEventScopeError: (scope: { kind: string }) => {
    if (scope.kind === "event_required") return Response.json({ code: "EVENT_REQUIRED" }, { status: 409 });
    if (scope.kind === "event_not_found") return Response.json({ code: "NOT_FOUND" }, { status: 404 });
    return null;
  },
}));

const ANNUAL = { kind: "annual", year: 2026 } as const;
const EVENT_ID = "6f1c0d6a-0000-4000-8000-000000000001";
const EVENT = { kind: "event", event: { id: EVENT_ID, status: "published" }, year: 2026 } as const;
const AMBIGUOUS = { kind: "event_required", year: 2026, candidates: [{ id: "e1" }, { id: "e2" }] } as const;

const scopeCondition = vi.hoisted(() => ({ spy: vi.fn() }));
vi.mock("@playa-os/portal-data/members/bike-rental-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/members/bike-rental-scope")>();
  scopeCondition.spy.mockImplementation(actual.bikeRentalScopeCondition);
  return { ...actual, bikeRentalScopeCondition: scopeCondition.spy };
});

const mockLoadWaiver = vi.fn();
vi.mock("@playa-os/portal-data/bikes/waiver-scope", () => ({
  loadBikeWaiverStatus: (...args: unknown[]) => mockLoadWaiver(...args),
}));
const mockReserveEventBike = vi.fn();
vi.mock("@playa-os/portal-data/bikes/writers", () => ({
  reserveEventBike: (...args: unknown[]) => mockReserveEventBike(...args),
}));

const mockAssertAnnualBikeYearOpen = vi.fn();
vi.mock("@playa-os/portal-data/members/bikes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/members/bikes")>();
  return {
    MemberBikeError: actual.MemberBikeError,
    YEAR_MOVED_TO_EVENT: actual.YEAR_MOVED_TO_EVENT,
    assertAnnualBikeYearOpen: (...args: unknown[]) => mockAssertAnnualBikeYearOpen(...args),
  };
});

const mockLockOrg = vi.fn();
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({
  lockOrgShare: (...args: unknown[]) => mockLockOrg(...args),
}));

const mockFindManyBikeTypes = vi.fn();
const mockFindFirstDocument = vi.fn();
const mockFindFirstDocumentSignature = vi.fn();
const mockFindFirstBikeType = vi.fn();
const mockFindFirstBikeRental = vi.fn();
const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();

const mockLockMember = vi.fn();
const txCalls = { open: 0 };

vi.mock("@playa-os/db/client", () => {
  const dbAdmin = {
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
    // POST runs in one transaction: the member lock is the tx's select…for("update").
    transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      txCalls.open += 1;
      const tx = {
        ...dbAdmin,
        select: () => ({ from: () => ({ where: () => ({ for: (mode: string) => mockLockMember(mode) }) }) }),
        insert: (...args: unknown[]) => mockInsertChain(...args),
      };
      try {
        return await callback(tx);
      } finally {
        txCalls.open -= 1;
      }
    },
  };
  return { dbAdmin };
});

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

beforeEach(() => {
  mockScope.mockReset().mockResolvedValue(ANNUAL);
  mockRefusedForArchived.mockReset().mockResolvedValue(false);
  mockLoadWaiver.mockReset().mockResolvedValue({ documentId: null, signed: false });
  mockReserveEventBike.mockReset();
});

/** The GET rental query chain: select().from().leftJoin().leftJoin().where().limit(). */
function mockRentalQuery(rows: unknown[] = []) {
  const limitMock = vi.fn().mockResolvedValue(rows);
  const whereMock = vi.fn(() => ({ limit: limitMock }));
  const leftJoinMock2 = vi.fn(() => ({ where: whereMock }));
  const leftJoinMock1 = vi.fn(() => ({ leftJoin: leftJoinMock2 }));
  mockSelectChain.mockReturnValue({ from: vi.fn(() => ({ leftJoin: leftJoinMock1 })) });
  return whereMock;
}

describe("without a configured camp year", () => {
  it("refuses GET and POST with 400 instead of using the clock year", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1", orgId: "org-1", role: "member" } as never,
      error: null,
    });
    mockScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    for (const res of [await GET(makeGetRequest()), await POST(makePostRequest({ bikeTypeId: crypto.randomUUID() }))]) {
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "Bike rentals are unavailable until a camp year is configured" });
    }
    expect(mockAssertAnnualBikeYearOpen).not.toHaveBeenCalled();
  });
});

describe("GET /api/member/bikes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
      status: 401,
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
    mockAssertAnnualBikeYearOpen.mockReset();
    mockAssertAnnualBikeYearOpen.mockResolvedValue(undefined);
    mockLockMember.mockReset();
    mockLockMember.mockResolvedValue([{ id: "user-1" }]);
    mockLockOrg.mockReset();
    mockLockOrg.mockResolvedValue(undefined);
  });

  it("locks the org, then the member, then reads the migrated-year refusal on the same transaction (playa-0i3qp.11.39)", async () => {
    mockMemberAuth();
    const { dbAdmin } = await import("@playa-os/db/client");
    mockAssertAnnualBikeYearOpen.mockImplementation(async () => {
      // The refusal runs inside the transaction, after the org and the member's profile lock.
      expect(txCalls.open).toBe(1);
      expect(mockLockMember).toHaveBeenCalledWith("update");
      expect(mockLockOrg.mock.invocationCallOrder[0]).toBeLessThan(mockLockMember.mock.invocationCallOrder[0]);
      throw new (await import("@playa-os/portal-data/members/bikes")).MemberBikeError("validation", "refused");
    });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));

    expect(res.status).toBe(400);
    const [db] = mockAssertAnnualBikeYearOpen.mock.calls[0] ?? [];
    expect(db).not.toBe(dbAdmin);
    expect(mockLockOrg).toHaveBeenCalledWith(db, "org-1");
    expect(mockInsertChain).not.toHaveBeenCalled();
  });

  it("returns 404 without checking or writing when the member's profile is gone", async () => {
    mockMemberAuth();
    mockLockMember.mockResolvedValue([]);

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));

    expect(res.status).toBe(404);
    expect(mockAssertAnnualBikeYearOpen).not.toHaveBeenCalled();
    expect(mockInsertChain).not.toHaveBeenCalled();
  });

  it("returns 400 and writes nothing when the camp year has become an event (playa-0i3qp.11.39)", async () => {
    mockMemberAuth();
    const { MemberBikeError, YEAR_MOVED_TO_EVENT } = await import("@playa-os/portal-data/members/bikes");
    mockAssertAnnualBikeYearOpen.mockRejectedValue(new MemberBikeError("validation", YEAR_MOVED_TO_EVENT));

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(YEAR_MOVED_TO_EVENT);
    expect(mockAssertAnnualBikeYearOpen).toHaveBeenCalledWith(expect.anything(), "org-1", 2026);
    expect(mockInsertChain).not.toHaveBeenCalled();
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
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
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

  it("looks up only an active bike type on the annual path (playa-0i3qp.11.2.64)", async () => {
    mockMemberAuth();
    mockFindFirstBikeType.mockResolvedValue(null);

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(404);
    const args = mockFindFirstBikeType.mock.calls[0]?.[0] as
      | { where: Parameters<PgDialect["sqlToQuery"]>[0] }
      | undefined;
    if (!args) throw new Error("bike type lookup was not called");
    const query = new PgDialect().sqlToQuery(args.where);
    expect(query.sql).toContain('"bike_types"."is_active" = $');
    expect(query.params).toContain(true);
  });

  it("checks only the year's event-less rentals for a duplicate annual reservation (playa-0i3qp.11.107)", async () => {
    mockMemberAuth();
    mockFindFirstBikeType.mockResolvedValue({ depositAmount: 50 });
    mockFindFirstBikeRental.mockResolvedValue({ id: "rental-1" });

    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(409);
    const args = mockFindFirstBikeRental.mock.calls[0]?.[0] as
      | { where: Parameters<PgDialect["sqlToQuery"]>[0] }
      | undefined;
    if (!args) throw new Error("rental lookup was not called");
    const query = new PgDialect().sqlToQuery(args.where);
    // An event rental of the same year (an unmapped event dated in it) is not an annual duplicate.
    expect(query.sql).toContain('"bike_rentals"."event_id" is null');
    expect(query.sql).toContain('"bike_rentals"."year" = $');
    expect(query.params).toContain(2026);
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
// Event scope (playa-0i3qp.11.2.64)
// =============================================================================

describe("the request's event scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLockOrg.mockReset();
  });

  it("GET in a single-event year reads the event's rental and waiver", async () => {
    mockMemberAuth();
    mockScope.mockResolvedValue(EVENT);
    mockFindManyBikeTypes.mockResolvedValue(bikeTypes);
    mockFindFirstDocument.mockResolvedValue({ id: "annual-waiver" });
    mockLoadWaiver.mockResolvedValue({ documentId: "event-waiver", signed: true });
    mockRentalQuery();

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ hasSignedWaiver: true, year: 2026, eventId: EVENT_ID });
    expect(mockScope).toHaveBeenCalledWith(expect.objectContaining({ id: "user-1" }), "read_member_event");
    expect(mockLoadWaiver).toHaveBeenCalledWith("org-1", "user-1", { kind: "event", event: { id: EVENT_ID } });
    // The annual waiver's signature is never read on the event path.
    expect(mockFindFirstDocumentSignature).not.toHaveBeenCalled();
    expect(scopeCondition.spy).toHaveBeenCalledWith("org-1", { kind: "event", event: { id: EVENT_ID } });
  });

  it("GET on the annual path keeps the configured year's event-less rentals", async () => {
    mockMemberAuth();
    mockFindManyBikeTypes.mockResolvedValue(bikeTypes);
    mockFindFirstDocument.mockResolvedValue(null);
    mockRentalQuery();

    const res = await GET(makeGetRequest());
    expect(await res.json()).toMatchObject({ year: 2026, eventId: null });
    expect(scopeCondition.spy).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2026 });
    expect(mockLoadWaiver).not.toHaveBeenCalled();
  });

  it("GET in a multi-event year with no event selected is 409 EVENT_REQUIRED", async () => {
    mockMemberAuth();
    mockScope.mockResolvedValue(AMBIGUOUS);
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(mockFindManyBikeTypes).not.toHaveBeenCalled();
  });

  it("POST in a single-event year reserves through the event writer", async () => {
    mockMemberAuth();
    mockScope.mockResolvedValue(EVENT);
    mockLoadWaiver.mockResolvedValue({ documentId: "event-waiver", signed: true });
    mockReserveEventBike.mockResolvedValue({ id: "rental-e", status: "pending_payment", depositAmount: "50.00" });
    const bikeTypeId = "550e8400-e29b-41d4-a716-446655440000";

    const res = await POST(makePostRequest({ bikeTypeId }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: "rental-e",
      status: "pending_payment",
      depositAmount: "50.00",
      waiverSigned: true,
    });
    expect(mockScope).toHaveBeenCalledWith(expect.objectContaining({ id: "user-1" }), "mutate_own");
    const reserveScope = { kind: "event", event: { id: EVENT_ID }, year: 2026 };
    expect(mockReserveEventBike).toHaveBeenCalledWith("org-1", reserveScope, "user-1", bikeTypeId, {
      documentId: "event-waiver",
      signed: true,
    });
    // The annual transaction never runs on the event path.
    expect(mockLockOrg).not.toHaveBeenCalled();
    expect(mockAssertAnnualBikeYearOpen).not.toHaveBeenCalled();
  });

  it("POST maps the event writer's conflict to 409", async () => {
    mockMemberAuth();
    mockScope.mockResolvedValue(EVENT);
    const { ConflictError } = await import("@playa-os/portal-infra/errors");
    mockReserveEventBike.mockRejectedValue(new ConflictError("You already have an active bike reservation"));
    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(409);
  });

  it("POST in a multi-event year with no event selected is 409 EVENT_REQUIRED and writes nothing", async () => {
    mockMemberAuth();
    mockScope.mockResolvedValue(AMBIGUOUS);
    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(mockReserveEventBike).not.toHaveBeenCalled();
    expect(mockInsertChain).not.toHaveBeenCalled();
  });

  it("POST for an archived event is 403 read-only", async () => {
    mockMemberAuth();
    mockScope.mockResolvedValue({ kind: "event_not_found" });
    mockRefusedForArchived.mockResolvedValue(true);
    const res = await POST(makePostRequest({ bikeTypeId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(403);
    expect(mockReserveEventBike).not.toHaveBeenCalled();
  });
});

// =============================================================================
// Additional GET branch coverage
// =============================================================================

describe("GET /api/member/bikes — additional branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 with 'Unauthorized' when user is null and error is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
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
