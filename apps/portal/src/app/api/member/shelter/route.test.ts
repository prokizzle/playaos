import type { NextRequest } from "next/server";

import type { AuthenticatedUserResult } from "@playa-os/portal-infra/api/auth";
import { LOCK_CONFLICT_MESSAGE } from "@playa-os/portal-infra/db/errors";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Off-contract auth result: the route must still answer 401 if the helper ever returns neither a user nor an error. */
const NO_USER_NO_ERROR = { user: null, error: null } as unknown as AuthenticatedUserResult;

// --- Mocks ---

const scopeMocks = vi.hoisted(() => ({
  requestHeaders: new Map<string, string>(),
  resolveEventContextSelection: vi.fn(),
  resolveEventContextAccess: vi.fn(),
  resolveEventScope: vi.fn(),
  loadEventComparisonYear: vi.fn(),
  getActiveYear: vi.fn(),
}));

// The real event-scope resolution (apps/portal/src/lib/request-event-scope.ts) runs over these:
// the header portal middleware forwards, the event lookup, and the configured-year rule.
vi.mock("next/headers", () => ({ headers: async () => new Headers([...scopeMocks.requestHeaders]) }));
vi.mock("@playa-os/portal-auth", () => ({
  resolveEventContextSelection: (...args: unknown[]) => scopeMocks.resolveEventContextSelection(...args),
  resolveEventContextAccess: (...args: unknown[]) => scopeMocks.resolveEventContextAccess(...args),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...args: unknown[]) => scopeMocks.resolveEventScope(...args),
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: (...args: unknown[]) => scopeMocks.loadEventComparisonYear(...args),
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => scopeMocks.getActiveYear(...args),
}));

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

vi.mock("@playa-os/portal-data/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@playa-os/portal-data/services/fee-calculator", () => ({
  calculateMemberFees: vi.fn().mockResolvedValue({
    feeTierId: "tier-1",
    finalAmount: 500,
    discountCodeId: null,
  }),
  updateMemberFees: vi.fn().mockResolvedValue(undefined),
  applyUserFeeAssignment: vi.fn().mockResolvedValue(undefined),
  isFeeTierNotFoundError: (error: unknown) => (error as { code?: string } | null)?.code === "fee_tier_not_found",
}));

const feeWrite = vi.hoisted(() => ({ insertIfAbsent: vi.fn() }));
vi.mock("@playa-os/portal-data/services/fee-assignment-updater", () => ({
  insertEventFeeAssignmentIfAbsent: (...args: unknown[]) => feeWrite.insertIfAbsent(...args),
}));

const mockFindFirstShelter = vi.fn();
const mockFindFirstProfile = vi.fn();
const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();
const mockUpdateChain = vi.fn();
const mockDeleteChain = vi.fn();

const mockAssertEventWritable = vi.fn();
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...args: unknown[]) => mockAssertEventWritable(...args),
}));

vi.mock("@playa-os/db/client", () => {
  const writes = {
    insert: (...args: unknown[]) => mockInsertChain(...args),
    update: (...args: unknown[]) => mockUpdateChain(...args),
    delete: (...args: unknown[]) => mockDeleteChain(...args),
  };
  // PATCH/DELETE lock the shelter in a transaction (playa-0i3qp.11.2.33): its
  // `select…for("update").limit(1)` reads the same queue as `query.shelters.findFirst`.
  const tx = {
    ...writes,
    select: () => ({
      from: () => ({
        where: (condition: unknown) => {
          // The PATCH/DELETE lookup's scope filter (playa-0i3qp.11.29), compiled by `lookupScope()`.
          capturedConditions.push(condition);
          return {
            for: () => ({
              limit: () =>
                mockFindFirstShelter().then((row: Record<string, unknown> | null) =>
                  row ? [{ eventId: null, ...row }] : [],
                ),
            }),
          };
        },
      }),
    }),
  };
  return {
    dbAdmin: {
      query: {
        shelters: { findFirst: (...args: unknown[]) => mockFindFirstShelter(...args) },
        profiles: { findFirst: (...args: unknown[]) => mockFindFirstProfile(...args) },
      },
      select: (...args: unknown[]) => mockSelectChain(...args),
      ...writes,
      transaction: (callback: (t: typeof tx) => Promise<unknown>) => callback(tx),
    },
  };
});
const shelterLocks = vi.hoisted(() => ({
  lockOrgKeyShare: vi.fn().mockResolvedValue(undefined),
  lockShelterProfiles: vi.fn(async (_tx: unknown, _orgId: string, ids: readonly string[]) => new Set(ids)),
}));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: shelterLocks.lockOrgKeyShare }));
vi.mock("@playa-os/portal-data/shelters/profile-lock", () => ({
  lockShelterProfiles: shelterLocks.lockShelterProfiles,
}));

// POST runs its checks and writes inside createShelterChecked's transaction (packages/portal-data
// pins the locks). The fake runs the route's hooks on `postTx`, in the helper's order.
const createMocks = vi.hoisted(() => ({
  createShelterChecked: vi.fn(),
  eligible: vi.fn(),
  rows: [] as unknown[][],
  inserts: [] as Record<string, unknown>[],
}));
vi.mock("@playa-os/portal-data/shelters/create-checked", () => ({
  createShelterChecked: (...args: unknown[]) => createMocks.createShelterChecked(...args),
}));
vi.mock("@playa-os/portal-data/shelters/event-eligibility", () => ({
  hasEventShelterEligibility: (...args: unknown[]) => createMocks.eligible(...args),
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { applyUserFeeAssignment, calculateMemberFees, updateMemberFees } = await import(
  "@playa-os/portal-data/services/fee-calculator"
);
const { GET, POST, PATCH, DELETE } = await import("./route");

function makeRequest(method: string, body?: Record<string, unknown>): NextRequest {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
  };
  if (body) init.body = JSON.stringify(body);
  return new Request("http://localhost/api/member/shelter", init) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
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

/**
 * Builds a thenable fluent Drizzle select chain resolving to `data`.
 */
function buildSelectChain(data: unknown) {
  const handler: ProxyHandler<object> = {
    get(_target, prop) {
      if (prop === "then") {
        return (resolve: (v: unknown) => void) => resolve(data);
      }
      return (...args: unknown[]) => {
        // where(condition) and innerJoin(table, on): record the SQL so tests can read the scope.
        if (prop === "where") capturedConditions.push(args[0]);
        if (prop === "innerJoin" || prop === "leftJoin") capturedConditions.push(args[1]);
        return new Proxy({}, handler);
      };
    },
  };
  return new Proxy({}, handler);
}

const capturedConditions: unknown[] = [];

/** Every where/join condition the GET built, compiled. */
function compiledConditions() {
  const dialect = new PgDialect();
  return capturedConditions.filter(Boolean).map((condition) => dialect.sqlToQuery(condition as SQL));
}

const EVENT_A = { id: "event-a", name: "Burn A", slug: "burn-a", startDate: "2026-08-24", endDate: "2026-09-01" };
const EVENT_B = { id: "event-b", name: "Burn B", slug: "burn-b", startDate: "2026-05-01", endDate: "2026-05-04" };
const published = (event: typeof EVENT_A) => ({ ...event, status: "published", timezone: "America/Los_Angeles" });

/** The configured camp year (2026) with no event: the annual path. */
function setAnnualScope() {
  scopeMocks.requestHeaders.clear();
  scopeMocks.getActiveYear.mockResolvedValue({ year: 2026, orgId: "org-1", status: "active" });
  scopeMocks.resolveEventScope.mockResolvedValue({ status: "annual", year: 2026 });
  scopeMocks.resolveEventContextSelection.mockResolvedValue(null);
  scopeMocks.resolveEventContextAccess.mockResolvedValue({ status: "missing" });
  scopeMocks.loadEventComparisonYear.mockResolvedValue(2026);
}

function selectEvent(event: ReturnType<typeof published> | null, eventId = event?.id ?? "event-x") {
  scopeMocks.requestHeaders.set("x-playaos-event-id", eventId);
  scopeMocks.resolveEventContextSelection.mockImplementation(async (_actor: unknown, selection: { eventId: string }) =>
    event && selection.eventId === event.id ? event : null,
  );
}

// =============================================================================
// GET /api/member/shelter
// =============================================================================

describe("GET /api/member/shelter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedConditions.length = 0;
    setAnnualScope();
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(401);
  });

  it("returns 401 with default message when error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns empty shelters and assignments when none exist", async () => {
    mockAuth();

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        // No assignment rows
        return buildSelectChain([]);
      }
      if (selectCallCount === 2) {
        // No shelters
        return buildSelectChain([]);
      }
      // Should not be called (empty shelter list skips occupant count query)
      return buildSelectChain([]);
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shelters).toHaveLength(0);
    expect(body.myAssignments).toHaveLength(0);
  });

  it("reads the configured year's event-less shelters on the annual path, not the clock's year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    mockAuth();
    mockSelectChain.mockImplementation(() => buildSelectChain([]));

    const res = await GET(makeRequest("GET"));
    vi.useRealTimers();

    expect(res.status).toBe(200);
    const scoped = compiledConditions().filter(({ sql }) => sql.includes('"shelters"."year"'));
    // The assignments join and the shelter list both read the configured year's annual rows.
    expect(scoped).toHaveLength(2);
    for (const { sql, params } of scoped) {
      expect(sql).toContain('"shelters"."event_id" is null');
      expect(params).toContain(2026);
      expect(params).not.toContain(2031);
    }
  });

  it("reads only the selected event's shelters and assignments, never a same-year event's", async () => {
    mockAuth();
    selectEvent(published(EVENT_A));
    mockSelectChain.mockImplementation(() => buildSelectChain([]));

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(200);
    const scoped = compiledConditions().filter(({ sql }) => sql.includes('"shelters"."event_id"'));
    expect(scoped).toHaveLength(2);
    for (const { sql, params } of scoped) {
      expect(sql).not.toContain('"shelters"."year"');
      expect(params).toContain("event-a");
      expect(params).not.toContain("event-b");
    }
  });

  it("returns empty lists without querying when no camp year is configured", async () => {
    mockAuth();
    scopeMocks.getActiveYear.mockResolvedValue(null);
    scopeMocks.resolveEventScope.mockResolvedValue({ status: "no_active_year" });

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ shelters: [], myAssignments: [] });
    expect(mockSelectChain).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED with the candidates when the configured year has several events", async () => {
    mockAuth();
    scopeMocks.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2026,
      candidates: [EVENT_A, EVENT_B],
    });
    scopeMocks.resolveEventContextSelection.mockImplementation(
      async (_actor: unknown, selection: { eventId: string }) =>
        selection.eventId === "event-a" ? published(EVENT_A) : published(EVENT_B),
    );

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(JSON.stringify(body)).toContain("EVENT_REQUIRED");
    expect(JSON.stringify(body)).toContain("event-a");
    expect(mockSelectChain).not.toHaveBeenCalled();
  });

  it("returns 404 for a foreign or unpublished eventId without querying shelters", async () => {
    mockAuth();
    selectEvent(null, "foreign-event");

    const res = await GET(makeRequest("GET"));

    expect(res.status).toBe(404);
    expect(mockSelectChain).not.toHaveBeenCalled();
  });

  it("handles an assignment row without shelter details", async () => {
    mockAuth();

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        return buildSelectChain([
          {
            assignmentId: "assign-1",
            shelterId: "shelter-1",
            isOwner: true,
            status: "confirmed",
            shelterId2: null,
            shelterName: null,
            shelterType: null,
            maxOccupants: null,
            rvLengthFt: null,
            rvAmperage: null,
            shelterLengthFt: null,
            shelterWidthFt: null,
            shelterHeightFt: null,
            needsPower: null,
            needsPumping: null,
            shelterDescription: null,
          },
        ]);
      }
      if (selectCallCount === 2) {
        return buildSelectChain([]);
      }
      return buildSelectChain([]);
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.myAssignments).toHaveLength(1);
    expect(body.myAssignments[0].shelter).toBeNull();
  });

  it("marks shelter as not owned when ownerUserId differs", async () => {
    mockAuth();

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        return buildSelectChain([]);
      }
      if (selectCallCount === 2) {
        return buildSelectChain([
          {
            id: "shelter-1",
            name: "Someone Else's RV",
            shelterType: "rv",
            maxOccupants: 4,
            ownerUserId: "other-user",
          },
        ]);
      }
      return buildSelectChain([{ shelterId: "shelter-1", cnt: 2 }]);
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shelters).toHaveLength(1);
    expect(body.shelters[0].isOwner).toBe(false);
    expect(body.shelters[0].currentOccupants).toBe(2);
  });

  it("returns 500 when db throws an error", async () => {
    mockAuth();
    mockSelectChain.mockImplementation(() => {
      throw new Error("DB connection failed");
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch shelters");
  });

  it("returns shelters and user assignments", async () => {
    mockAuth();

    let selectCallCount = 0;
    mockSelectChain.mockImplementation(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        // Assignment rows join
        return buildSelectChain([
          {
            assignmentId: "assign-1",
            shelterId: "shelter-1",
            isOwner: true,
            status: "confirmed",
            shelterId2: "shelter-1",
            shelterName: "My RV",
            shelterType: "rv",
            maxOccupants: 2,
            rvLengthFt: 30,
            rvAmperage: 50,
            shelterLengthFt: null,
            shelterWidthFt: null,
            shelterHeightFt: null,
            needsPower: true,
            needsPumping: true,
            shelterDescription: null,
          },
        ]);
      }
      if (selectCallCount === 2) {
        // All shelters
        return buildSelectChain([
          {
            id: "shelter-1",
            name: "My RV",
            shelterType: "rv",
            maxOccupants: 2,
            ownerUserId: "user-1",
          },
        ]);
      }
      // Occupant counts
      return buildSelectChain([{ shelterId: "shelter-1", cnt: 1 }]);
    });

    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.shelters).toHaveLength(1);
    expect(body.myAssignments).toHaveLength(1);
    expect(body.myAssignments[0].isOwner).toBe(true);
  });
});

// =============================================================================
// POST /api/member/shelter (create)
// =============================================================================

describe("POST /api/member/shelter", () => {
  const postTx = {
    select: () => buildSelectChain(createMocks.rows.shift() ?? []),
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        createMocks.inserts.push(values);
        return Promise.resolve([]);
      },
    }),
  };
  interface CreateCheck {
    beforeInsert?: (tx: unknown) => Promise<void>;
    afterInsert?: (tx: unknown, shelter: { id: string }) => Promise<void>;
  }
  const TENT = { shelterType: "tent", maxOccupants: 1, shelterLengthFt: 10, shelterWidthFt: 8, shelterHeightFt: 6 };
  const RV = { shelterType: "rv", maxOccupants: 1, rvAmperage: 30, rvLengthFt: 25 };

  beforeEach(() => {
    vi.clearAllMocks();
    capturedConditions.length = 0;
    createMocks.rows = [];
    createMocks.inserts.length = 0;
    setAnnualScope();
    mockAuth();
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });
    createMocks.eligible.mockResolvedValue(true);
    feeWrite.insertIfAbsent.mockReset();
    feeWrite.insertIfAbsent.mockImplementation(async (_tx: unknown, input: { feeTierId: string }) => input.feeTierId);
    createMocks.createShelterChecked.mockImplementation(
      async (_orgId: string, data: Record<string, unknown>, check: CreateCheck = {}) => {
        await check.beforeInsert?.(postTx);
        const shelter = { id: "new-shelter", ...data };
        await check.afterInsert?.(postTx, shelter);
        return shelter;
      },
    );
  });

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await POST(makeRequest("POST", { shelterType: "tent" }));
    expect(res.status).toBe(401);
  });

  it("returns 401 with default message when error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await POST(makeRequest("POST", { shelterType: "tent" }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("Unauthorized");
  });

  it("returns 400 for invalid body", async () => {
    const res = await POST(makeRequest("POST", {}));
    expect(res.status).toBe(400);
    expect(createMocks.createShelterChecked).not.toHaveBeenCalled();
  });

  it("returns 400 when contract validation fails for a dimensioned shelter with no dimensions", async () => {
    const res = await POST(makeRequest("POST", { shelterType: "tent", name: "Tent" }));
    expect(res.status).toBe(400);
    expect(createMocks.createShelterChecked).not.toHaveBeenCalled();
  });

  it("creates an annual shelter in the configured year, not the clock's, with its owner assignment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));

    const res = await POST(makeRequest("POST", { ...TENT, name: "My Tent" }));
    vi.useRealTimers();

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ shelterId: "new-shelter" });
    expect(createMocks.createShelterChecked).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ ownerUserId: "user-1", year: 2026, eventId: null, name: "My Tent" }),
      expect.anything(),
    );
    // The duplicate check reads the same year's event-less rows.
    const duplicate = compiledConditions().find(({ sql }) => sql.includes('"shelters"."owner_user_id"'));
    expect(duplicate?.sql).toContain('"shelters"."event_id" is null');
    expect(duplicate?.params).toContain(2026);
    expect(duplicate?.params).not.toContain(2031);
    expect(createMocks.inserts).toEqual([
      expect.objectContaining({
        shelterId: "new-shelter",
        eventId: null,
        userId: "user-1",
        isOwner: true,
        status: "confirmed",
      }),
    ]);
    expect(createMocks.eligible).not.toHaveBeenCalled();
  });

  it("creates on Jan 1 in the configured previous year, not the new clock year (playa-0i3qp.11.34)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-01T00:30:00Z"));

    const res = await POST(makeRequest("POST", { ...TENT, name: "My Tent" }));
    vi.useRealTimers();

    expect(res.status).toBe(201);
    expect(createMocks.createShelterChecked).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ year: 2026, eventId: null }),
      expect.anything(),
    );
    const duplicate = compiledConditions().find(({ sql }) => sql.includes('"shelters"."owner_user_id"'));
    expect(duplicate?.params).toContain(2026);
    expect(duplicate?.params).not.toContain(2027);
  });

  it("returns 409 when the member already owns an annual shelter that year, writing nothing", async () => {
    createMocks.rows = [[{ id: "existing-shelter" }]];

    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("You already have a shelter registered for this year");
    expect(createMocks.inserts).toHaveLength(0);
  });

  it("bills an annual RV add-on to the configured year on the create's transaction", async () => {
    const res = await POST(makeRequest("POST", RV));

    expect(res.status).toBe(201);
    expect(calculateMemberFees).toHaveBeenCalledWith("user-1", "rv", 30, null, undefined, {
      orgId: "org-1",
      scope: { year: 2026, eventId: null },
      client: postTx,
    });
    expect(applyUserFeeAssignment).toHaveBeenCalledWith(postTx, "user-1", "tier-1", null, "addon", "org-1", {
      year: 2026,
      eventId: null,
    });
    expect(updateMemberFees).not.toHaveBeenCalled();
  });

  it("bills no fee for a shelter that is not an RV", async () => {
    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(201);
    expect(calculateMemberFees).not.toHaveBeenCalled();
    expect(applyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("creates the selected event's shelter, billed to that event, after the eligibility check", async () => {
    selectEvent(published(EVENT_A));

    const res = await POST(makeRequest("POST", RV));

    expect(res.status).toBe(201);
    expect(scopeMocks.resolveEventContextSelection).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventId: "event-a" }),
      "mutate_confirmed_own",
    );
    expect(createMocks.createShelterChecked).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ ownerUserId: "user-1", eventId: "event-a" }),
      expect.anything(),
    );
    expect(createMocks.eligible).toHaveBeenCalledWith(postTx, {
      orgId: "org-1",
      eventId: "event-a",
      profileId: "user-1",
    });
    const duplicate = compiledConditions().find(({ sql }) => sql.includes('"shelters"."owner_user_id"'));
    expect(duplicate?.sql).not.toContain('"shelters"."year"');
    expect(duplicate?.params).toContain("event-a");
    expect(createMocks.inserts).toEqual([expect.objectContaining({ shelterId: "new-shelter", eventId: "event-a" })]);
    const scope = { year: null, eventId: "event-a" };
    expect(calculateMemberFees).toHaveBeenCalledWith("user-1", "rv", 30, null, undefined, {
      orgId: "org-1",
      scope,
      client: postTx,
    });
    // An event add-on is written without overwriting one committed after the pre-check.
    expect(feeWrite.insertIfAbsent).toHaveBeenCalledWith(postTx, {
      userId: "user-1",
      feeTierId: "tier-1",
      feeType: "addon",
      orgId: "org-1",
      eventId: "event-a",
    });
    expect(applyUserFeeAssignment).not.toHaveBeenCalled();
  });

  it("returns 409 when another writer committed a different event add-on after the pre-check", async () => {
    selectEvent(published(EVENT_A));
    // The pre-check finds no add-on; by the write, an admin assign_fee has committed another tier.
    createMocks.rows = [[], []];
    feeWrite.insertIfAbsent.mockResolvedValueOnce("tier-other");

    const res = await POST(makeRequest("POST", RV));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("An RV add-on fee is already assigned for this event");
    // The refusal is thrown inside the create's transaction, so the shelter rolls back with it.
    expect(feeWrite.insertIfAbsent).toHaveBeenCalledOnce();
  });

  it("returns 409 when the member already owns a shelter in the selected event", async () => {
    selectEvent(published(EVENT_A));
    createMocks.rows = [[{ id: "existing-shelter" }]];

    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("You already have a shelter registered for this event");
    expect(createMocks.inserts).toHaveLength(0);
  });

  it("returns 404 with no write when the member does not attend the selected event", async () => {
    selectEvent(published(EVENT_A));
    createMocks.eligible.mockResolvedValue(false);

    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(404);
    expect(createMocks.inserts).toHaveLength(0);
  });

  it("returns 409 when the event already has a different RV add-on for the member", async () => {
    selectEvent(published(EVENT_A));
    createMocks.rows = [[], [{ feeTierId: "tier-other" }]];

    const res = await POST(makeRequest("POST", RV));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("An RV add-on fee is already assigned for this event");
    expect(applyUserFeeAssignment).not.toHaveBeenCalled();
    expect(createMocks.inserts).toHaveLength(0);
  });

  it("returns 400 when the scope has no RV fee tier, writing nothing", async () => {
    vi.mocked(calculateMemberFees).mockRejectedValueOnce(
      Object.assign(new Error('No active "rv_30amp" fee tier'), { code: "fee_tier_not_found" }),
    );

    const res = await POST(makeRequest("POST", RV));

    expect(res.status).toBe(400);
    expect(createMocks.inserts).toHaveLength(0);
  });

  it("returns 403 when the selected event is archived by the time the create locks it", async () => {
    selectEvent(published(EVENT_A));
    createMocks.createShelterChecked.mockRejectedValueOnce(new EventReadOnlyError());

    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(403);
  });

  it("returns 400 without creating when no camp year is configured", async () => {
    scopeMocks.getActiveYear.mockResolvedValue(null);
    scopeMocks.resolveEventScope.mockResolvedValue({ status: "no_active_year" });

    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(400);
    expect(createMocks.createShelterChecked).not.toHaveBeenCalled();
  });

  it("returns 404 for a foreign or unpublished eventId without creating", async () => {
    selectEvent(null, "foreign-event");

    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(404);
    expect(createMocks.createShelterChecked).not.toHaveBeenCalled();
  });

  it("uses fallback notification name when profile not found", async () => {
    mockFindFirstProfile.mockResolvedValue(null);
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(201);
    expect(vi.mocked(notifyAdminsOfMemberChange)).toHaveBeenCalledWith(
      expect.objectContaining({ memberName: "A member" }),
    );
  });

  it("returns 500 when db throws", async () => {
    createMocks.createShelterChecked.mockRejectedValueOnce(new Error("DB error"));

    const res = await POST(makeRequest("POST", TENT));

    expect(res.status).toBe(500);
  });
});

// =============================================================================
// PATCH /api/member/shelter (update)
// =============================================================================

describe("PATCH /api/member/shelter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await PATCH(makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue(null);

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(404);
  });

  it("returns 403 if not the owner", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "other-user",
      shelterType: "tent",
    });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid body (missing shelterId)", async () => {
    mockAuth();
    const res = await PATCH(makeRequest("PATCH", { name: "Updated" }));
    expect(res.status).toBe(400);
  });

  it("updates RV shelter with amperage and recalculates fees", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
      year: 2027,
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        rvLengthFt: 35,
        rvAmperage: 50,
      }),
    );
    expect(res.status).toBe(200);
    // An annual shelter bills its own year, never the server clock (playa-0i3qp.11.3.17).
    const annual = { year: 2027, eventId: null };
    // Its lookups read on the shelter's transaction, not a second dbAdmin connection.
    const [[, , , , , options]] = vi.mocked(calculateMemberFees).mock.calls;
    expect(options).toMatchObject({ orgId: "org-1", scope: annual });
    expect(options?.client).toBeDefined();
    expect(options?.client).toBe(vi.mocked(applyUserFeeAssignment).mock.calls[0]?.[0]);
    // The fee is written on the shelter's transaction, not through the self-committing helper.
    expect(vi.mocked(applyUserFeeAssignment)).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
      "tier-1",
      null,
      "addon",
      "org-1",
      annual,
    );
    expect(vi.mocked(updateMemberFees)).not.toHaveBeenCalled();
  });

  it("bills an event shelter's amperage change to its event", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
      year: null,
      eventId: "event-1",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });
    mockUpdateChain.mockReturnValue({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) })) });

    const res = await PATCH(
      makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001", rvAmperage: 30 }),
    );

    expect(res.status).toBe(200);
    const event = { year: null, eventId: "event-1" };
    expect(vi.mocked(calculateMemberFees)).toHaveBeenCalledWith("user-1", "rv", 30, null, undefined, {
      orgId: "org-1",
      scope: event,
      client: expect.anything(),
    });
    expect(vi.mocked(applyUserFeeAssignment)).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
      "tier-1",
      null,
      "addon",
      "org-1",
      event,
    );
  });

  it("returns 404 for a legacy shelter with no event and no year, billing nothing (playa-0i3qp.11.29)", async () => {
    mockAuth();
    setAnnualScope();
    capturedConditions.length = 0;
    // The scoped lookup cannot match a row with no year, as the member Server Action cannot either.
    mockFindFirstShelter.mockResolvedValueOnce(null);
    vi.mocked(applyUserFeeAssignment).mockClear();

    const res = await PATCH(
      makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001", rvAmperage: 50 }),
    );

    expect(res.status).toBe(404);
    const lookup = compiledConditions().at(-1);
    expect(lookup?.sql).toContain('"shelters"."event_id" is null');
    expect(lookup?.sql).toContain('"shelters"."year" =');
    expect(lookup?.params).toContain(2026);
    expect(vi.mocked(calculateMemberFees)).not.toHaveBeenCalled();
    expect(vi.mocked(applyUserFeeAssignment)).not.toHaveBeenCalled();
    expect(mockUpdateChain).not.toHaveBeenCalled();
  });

  it("updates RV shelter rvLengthFt without amperage (no fee recalc)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    vi.mocked(calculateMemberFees).mockClear();

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        rvLengthFt: 40,
      }),
    );
    expect(res.status).toBe(200);
    expect(vi.mocked(calculateMemberFees)).not.toHaveBeenCalled();
  });

  it("updates dimensioned shelter (tent) with dimensions", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterLengthFt: 12,
        shelterWidthFt: 10,
        shelterHeightFt: 8,
      }),
    );
    expect(res.status).toBe(200);
  });

  it("returns 400 when contract validation fails for dimensioned shelter with null dimensions", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "shiftpod",
    });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterLengthFt: null,
        shelterWidthFt: null,
        shelterHeightFt: null,
      }),
    );
    expect(res.status).toBe(400);
  });

  it("updates non-dimensioned, non-RV shelter maxOccupants only", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "other",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        maxOccupants: 5,
      }),
    );
    expect(res.status).toBe(200);
  });

  it("updates vehicle shelter (van) with needsPower and needsPumping", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "van",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        needsPower: true,
        needsPumping: true,
      }),
    );
    expect(res.status).toBe(200);
  });

  it("updates 'other' shelter description", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "other",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterDescription: "A custom geodesic dome",
      }),
    );
    expect(res.status).toBe(200);
  });

  it("clears name to null when empty string provided", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "",
      }),
    );
    expect(res.status).toBe(200);
  });

  it("uses fallback notification name when profile not found", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
    });
    mockFindFirstProfile.mockResolvedValue(null);

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        maxOccupants: 3,
      }),
    );
    expect(res.status).toBe(200);
    expect(vi.mocked(notifyAdminsOfMemberChange)).toHaveBeenCalledWith(
      expect.objectContaining({ memberName: "A member" }),
    );
  });

  it("returns 500 when db throws", async () => {
    mockAuth();

    mockFindFirstShelter.mockRejectedValueOnce(new Error("DB error"));

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update shelter");
  });

  it("answers a lock abort with a retryable 409 and the shared copy (playa-0i3qp.11.2.38)", async () => {
    setAnnualScope();
    mockAuth();
    mockFindFirstShelter.mockRejectedValueOnce(Object.assign(new Error("Failed query"), { cause: { code: "40P01" } }));

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated",
      }),
    );
    expect(await res.json()).toEqual({ error: LOCK_CONFLICT_MESSAGE });
    expect(res.status).toBe(409);
  });

  it("returns 500 with generic message for non-Error throws in PATCH", async () => {
    mockAuth();

    mockFindFirstShelter.mockRejectedValueOnce("string error");

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to update shelter");
  });

  it("updates vehicle shelter with only needsPower (needsPumping undefined)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "car",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        needsPower: false,
        // needsPumping intentionally omitted
      }),
    );
    expect(res.status).toBe(200);
  });

  it("updates vehicle shelter with only needsPumping (needsPower undefined)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "truck",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        needsPumping: true,
        // needsPower intentionally omitted
      }),
    );
    expect(res.status).toBe(200);
  });

  it("updates dimensioned shelter with null shelterHeightFt (falsy branch in string conversion)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    // shelterHeightFt is null triggers the ternary's false branch: null instead of String()
    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterLengthFt: 12,
        shelterWidthFt: 10,
        shelterHeightFt: null,
      }),
    );
    // A tent missing height is a deterministic contract precondition → 400.
    expect(res.status).toBe(400);
  });

  it("updates 'other' shelter with null shelterDescription clears it via ?? null", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "other",
    });

    // Contract throws for null description on "other" type → mapped to 400.
    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        shelterDescription: null,
      }),
    );
    expect(res.status).toBe(400);
  });

  it("updates shelter name successfully", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    mockUpdateChain.mockReturnValue({ set: setMock });

    const res = await PATCH(
      makeRequest("PATCH", {
        shelterId: "00000000-0000-4000-8000-000000000001",
        name: "Updated Tent",
      }),
    );
    expect(res.status).toBe(200);
  });
});

// =============================================================================
// DELETE /api/member/shelter
// =============================================================================

describe("DELETE /api/member/shelter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
      status: 401,
    });
    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
  });

  it("returns 401 with default Unauthorized message when error is null and user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(NO_USER_NO_ERROR);
    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 404 if shelter not found", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue(null);

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(404);
  });

  it("returns 403 if not the owner", async () => {
    mockAuth();
    mockFindFirstShelter.mockResolvedValue({
      id: "shelter-1",
      ownerUserId: "other-user",
      shelterType: "tent",
      rvAmperage: null,
      name: "Other Tent",
    });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(403);
  });

  it("returns 400 for invalid body (missing shelterId)", async () => {
    mockAuth();
    const res = await DELETE(makeRequest("DELETE", {}));
    expect(res.status).toBe(400);
  });

  it("returns 400 for non-UUID shelterId", async () => {
    mockAuth();
    const res = await DELETE(makeRequest("DELETE", { shelterId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("deletes RV shelter and cleans up fee assignments", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "rv",
      rvAmperage: 50,
      name: "My RV",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    // delete is called twice: once for feeAssignments, once for shelters
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    // Should have called delete twice (fee assignments + shelter)
    expect(mockDeleteChain).toHaveBeenCalledTimes(2);
  });

  describe("add-on fee cleanup scope (playa-0i3qp.11.2.33)", () => {
    const sqlOf = async (condition: unknown) => {
      const { PgDialect } = await import("drizzle-orm/pg-core");
      return new PgDialect().sqlToQuery(condition as Parameters<InstanceType<typeof PgDialect>["sqlToQuery"]>[0]);
    };
    async function deleteRv(scope: { eventId: string | null; year: number | null }) {
      mockAuth();
      mockFindFirstShelter.mockResolvedValueOnce({
        id: "shelter-1",
        ownerUserId: "user-1",
        shelterType: "rv",
        name: "My RV",
        ...scope,
      });
      mockFindFirstProfile.mockResolvedValue({ name: "Test User" });
      const whereMock = vi.fn().mockResolvedValue(undefined);
      mockDeleteChain.mockReturnValue({ where: whereMock });
      const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
      expect(res.status).toBe(200);
      return whereMock;
    }

    it("removes an event shelter's fee by its event, not by any year", async () => {
      const whereMock = await deleteRv({ eventId: "event-1", year: null });
      const fee = await sqlOf(whereMock.mock.calls[0][0]);
      expect(fee.sql).toContain('"fee_assignments"."event_id" =');
      expect(fee.sql).not.toContain('"fee_assignments"."year"');
      expect(fee.params).toEqual(expect.arrayContaining(["org-1", "user-1", "addon", "event-1"]));
    });

    it("removes an annual shelter's fee for the configured year, not the clock's", async () => {
      scopeMocks.getActiveYear.mockResolvedValue({ year: 2024, orgId: "org-1", status: "active" });
      scopeMocks.resolveEventScope.mockResolvedValue({ status: "annual", year: 2024 });
      const whereMock = await deleteRv({ eventId: null, year: 2024 });
      const fee = await sqlOf(whereMock.mock.calls[0][0]);
      expect(fee.sql).toContain('"fee_assignments"."event_id" is null');
      expect(fee.params).toEqual(expect.arrayContaining(["org-1", "user-1", "addon", 2024]));
      expect(fee.params).not.toContain(new Date().getFullYear());
    });

    it("returns 404 for a legacy shelter with no event and no year, touching no fee (playa-0i3qp.11.29)", async () => {
      mockAuth();
      setAnnualScope();
      capturedConditions.length = 0;
      mockFindFirstShelter.mockResolvedValueOnce(null);

      const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));

      expect(res.status).toBe(404);
      const lookup = compiledConditions().at(-1);
      expect(lookup?.sql).toContain('"shelters"."event_id" is null');
      expect(lookup?.params).toContain(2026);
      expect(mockDeleteChain).not.toHaveBeenCalled();
    });
  });

  it("deletes trailer shelter and cleans up fee assignments", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "trailer",
      rvAmperage: 30,
      name: "My Trailer",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    expect(mockDeleteChain).toHaveBeenCalledTimes(2);
  });

  it("uses fallback notification name when profile not found", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
      rvAmperage: null,
      name: "My Tent",
    });
    mockFindFirstProfile.mockResolvedValue(null);

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    expect(vi.mocked(notifyAdminsOfMemberChange)).toHaveBeenCalledWith(
      expect.objectContaining({ memberName: "A member" }),
    );
  });

  it("deletes shelter with no name (uses 'Unnamed' in notification)", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
      rvAmperage: null,
      name: null,
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    expect(vi.mocked(notifyAdminsOfMemberChange)).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: ['Deleted their tent shelter "Unnamed"'],
      }),
    );
  });

  it("returns 500 when db throws", async () => {
    mockAuth();
    mockFindFirstShelter.mockRejectedValueOnce(new Error("DB error"));

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to delete shelter");
  });

  it("returns 500 with generic message for non-Error throws", async () => {
    mockAuth();
    mockFindFirstShelter.mockRejectedValueOnce("string error");

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to delete shelter");
  });

  it("deletes shelter successfully", async () => {
    mockAuth();

    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
      rvAmperage: null,
      name: "My Tent",
    });
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });

    const whereMock = vi.fn().mockResolvedValue(undefined);
    mockDeleteChain.mockReturnValue({ where: whereMock });

    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});

// =============================================================================
// Archived events (ADR-132, playa-0i3qp.11.2.33)
// =============================================================================

describe("PATCH and DELETE /api/member/shelter on an archived event", () => {
  const EVENT_ID = "11111111-1111-4111-8111-111111111111";
  const owned = { id: "shelter-1", ownerUserId: "user-1", shelterType: "rv", name: "My RV", eventId: EVENT_ID };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockAssertEventWritable.mockReset();
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    mockAssertEventWritable.mockRejectedValueOnce(new EventReadOnlyError());
    mockAuth();
    mockFindFirstShelter.mockResolvedValueOnce(owned);
  });

  it("refuses an edit with 403 and writes nothing", async () => {
    const res = await PATCH(
      makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001", rvAmperage: 50 }),
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only" });
    expect(mockAssertEventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", EVENT_ID);
    expect(mockUpdateChain).not.toHaveBeenCalled();
    expect(updateMemberFees).not.toHaveBeenCalled();
  });

  it("refuses deleting the shelter with 403, so its add-on fee stays", async () => {
    const res = await DELETE(makeRequest("DELETE", { shelterId: "00000000-0000-4000-8000-000000000001" }));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only" });
    expect(mockDeleteChain).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/member/shelter fee and shelter commit together (playa-0i3qp.11.2.33)", () => {
  it("leaves the fee rows unchanged when the shelter write fails", async () => {
    vi.clearAllMocks();
    mockAuth();
    mockFindFirstShelter.mockResolvedValueOnce({ id: "shelter-1", ownerUserId: "user-1", shelterType: "rv" });

    // A ledger the transaction stages into and only publishes on commit.
    const committed: string[] = [];
    let staged: string[] = [];
    const { dbAdmin } = await import("@playa-os/db/client");
    const realTransaction = dbAdmin.transaction;
    const transaction = vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      staged = [];
      const result = await (realTransaction as (cb: typeof callback) => Promise<unknown>)(callback);
      committed.push(...staged);
      return result;
    });
    Object.assign(dbAdmin, { transaction });
    vi.mocked(applyUserFeeAssignment).mockImplementationOnce(async () => {
      staged.push("addon:tier-1");
    });
    mockUpdateChain.mockReturnValue({
      set: () => ({ where: () => Promise.reject(new Error("shelter write failed")) }),
    });

    try {
      const res = await PATCH(
        makeRequest("PATCH", { shelterId: "00000000-0000-4000-8000-000000000001", rvAmperage: 50 }),
      );

      expect(res.status).toBe(500);
      expect(applyUserFeeAssignment).toHaveBeenCalledOnce();
      expect(committed).toEqual([]);
      expect(updateMemberFees).not.toHaveBeenCalled();
    } finally {
      Object.assign(dbAdmin, { transaction: realTransaction });
    }
  });
});

describe("PATCH and DELETE /api/member/shelter are scoped to the request (playa-0i3qp.11.29)", () => {
  const shelterId = "00000000-0000-4000-8000-000000000001";
  const send = {
    PATCH: () => PATCH(makeRequest("PATCH", { shelterId, name: "Renamed" })),
    DELETE: () => DELETE(makeRequest("DELETE", { shelterId })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockFindFirstShelter.mockReset();
    mockAuth();
    setAnnualScope();
    capturedConditions.length = 0;
    mockFindFirstProfile.mockResolvedValue({ name: "Test User" });
    mockUpdateChain.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) });
    mockDeleteChain.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
  });

  it.each(["PATCH", "DELETE"] as const)("%s looks the shelter up only in the selected event", async (method) => {
    selectEvent(published(EVENT_A));
    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
      eventId: "event-a",
      year: null,
    });

    const res = await send[method]();

    expect(res.status).toBe(200);
    const lookup = compiledConditions().at(-1);
    expect(lookup?.sql).toContain('"shelters"."event_id" =');
    expect(lookup?.sql).not.toContain('"shelters"."year"');
    expect(lookup?.params).toEqual(
      expect.arrayContaining(["00000000-0000-4000-8000-000000000001", "org-1", "event-a"]),
    );
  });

  it.each(["PATCH", "DELETE"] as const)(
    "%s returns 404, not 403, for another member's shelter in another event",
    async (method) => {
      selectEvent(published(EVENT_A));
      // The shelter belongs to event B and another member; the event-A lookup does not match it.
      mockFindFirstShelter.mockResolvedValueOnce(null);

      const res = await send[method]();

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Shelter not found" });
      expect(compiledConditions().at(-1)?.params).toContain("event-a");
      expect(mockUpdateChain).not.toHaveBeenCalled();
      expect(mockDeleteChain).not.toHaveBeenCalled();
    },
  );

  it.each(["PATCH", "DELETE"] as const)("%s returns 404 for a legacy no-event row under an event", async (method) => {
    selectEvent(published(EVENT_A));
    mockFindFirstShelter.mockResolvedValueOnce(null);

    const res = await send[method]();

    expect(res.status).toBe(404);
    expect(compiledConditions().at(-1)?.sql).not.toContain("is null");
    expect(mockDeleteChain).not.toHaveBeenCalled();
  });

  it.each(["PATCH", "DELETE"] as const)("%s looks up only the configured year's event-less rows", async (method) => {
    mockFindFirstShelter.mockResolvedValueOnce({
      id: "shelter-1",
      ownerUserId: "user-1",
      shelterType: "tent",
      eventId: null,
      year: 2026,
    });

    const res = await send[method]();

    expect(res.status).toBe(200);
    const lookup = compiledConditions().at(-1);
    expect(lookup?.sql).toContain('"shelters"."event_id" is null');
    expect(lookup?.sql).toContain('"shelters"."year" =');
    expect(lookup?.params).toContain(2026);
  });

  it.each(["PATCH", "DELETE"] as const)(
    "%s returns 409 EVENT_REQUIRED without a lookup when ambiguous",
    async (method) => {
      scopeMocks.resolveEventScope.mockResolvedValue({
        status: "event_required",
        year: 2026,
        candidates: [EVENT_A, EVENT_B],
      });
      scopeMocks.resolveEventContextSelection.mockImplementation(
        async (_actor: unknown, selection: { eventId: string }) =>
          selection.eventId === "event-a" ? published(EVENT_A) : published(EVENT_B),
      );

      const res = await send[method]();

      expect(res.status).toBe(409);
      expect(JSON.stringify(await res.json())).toContain("EVENT_REQUIRED");
      expect(mockFindFirstShelter).not.toHaveBeenCalled();
    },
  );

  it.each(["PATCH", "DELETE"] as const)(
    "%s returns 400 without a lookup when no camp year is configured",
    async (method) => {
      scopeMocks.getActiveYear.mockResolvedValue(null);
      scopeMocks.resolveEventScope.mockResolvedValue({ status: "no_active_year" });

      const res = await send[method]();

      expect(res.status).toBe(400);
      expect(mockFindFirstShelter).not.toHaveBeenCalled();
    },
  );
});

describe("PATCH and DELETE /api/member/shelter refused for an archived event (#2356 review)", () => {
  const shelterId = "00000000-0000-4000-8000-000000000001";
  const ARCHIVED = { ...published(EVENT_A), status: "archived" };
  const send = {
    PATCH: () => PATCH(makeRequest("PATCH", { shelterId, name: "Renamed" })),
    DELETE: () => DELETE(makeRequest("DELETE", { shelterId })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockFindFirstShelter.mockReset();
    mockAuth();
    setAnnualScope();
  });

  /** The member takes part in the archived event, so read_own admits it. */
  function participatesInArchived() {
    scopeMocks.resolveEventContextAccess.mockImplementation(
      async (_actor: unknown, selection: { eventId: string }, operation: string) =>
        selection.eventId === "event-a" && operation === "read_own"
          ? { status: "allowed", event: ARCHIVED }
          : { status: "missing" },
    );
  }

  it.each(["PATCH", "DELETE"] as const)(
    "%s answers 403 read-only, not 404, for an explicitly selected archived event",
    async (method) => {
      // The write operations admit only published events, so the selection itself is refused.
      selectEvent(null, "event-a");
      participatesInArchived();

      const res = await send[method]();

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "This event is archived and read-only" });
      expect(scopeMocks.resolveEventContextAccess).toHaveBeenCalledWith(
        { orgId: "org-1", profileId: "user-1", role: "member" },
        { eventId: "event-a", source: "url" },
        "read_own",
      );
      expect(mockFindFirstShelter).not.toHaveBeenCalled();
      expect(mockUpdateChain).not.toHaveBeenCalled();
      expect(mockDeleteChain).not.toHaveBeenCalled();
    },
  );

  it.each(["PATCH", "DELETE"] as const)(
    "%s answers 403 read-only, not 409, when the configured year's one event is archived",
    async (method) => {
      scopeMocks.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT_A, year: 2026 });
      participatesInArchived();

      const res = await send[method]();

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "This event is archived and read-only" });
      expect(mockFindFirstShelter).not.toHaveBeenCalled();
      expect(mockDeleteChain).not.toHaveBeenCalled();
    },
  );

  it.each(["PATCH", "DELETE"] as const)(
    "%s keeps 404 for a selected event the member cannot use at all",
    async (method) => {
      selectEvent(null, "event-a");
      scopeMocks.resolveEventContextAccess.mockResolvedValue({ status: "denied", eventStatus: "archived" });

      const res = await send[method]();

      expect(res.status).toBe(404);
      expect(mockFindFirstShelter).not.toHaveBeenCalled();
    },
  );

  it.each(["PATCH", "DELETE"] as const)("%s keeps 404 for a published event refused for the write", async (method) => {
    selectEvent(null, "event-a");
    scopeMocks.resolveEventContextAccess.mockResolvedValue({ status: "allowed", event: published(EVENT_A) });

    const res = await send[method]();

    expect(res.status).toBe(404);
  });
});
