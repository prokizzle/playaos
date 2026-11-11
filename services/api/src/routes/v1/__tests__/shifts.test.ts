import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock @playa-os/db before importing the router so apiKeyAuth uses our stub
// and the route handlers call our shift query stubs instead of the real DB.
const validateApiKeyMock = vi.fn();
const createShiftMock = vi.fn();
const updateShiftMock = vi.fn();
const setShiftPublishedMock = vi.fn();
const deleteShiftMock = vi.fn();
const assignMemberToShiftMock = vi.fn();
const signUpForShiftMock = vi.fn();
const getShiftByIdMock = vi.fn();
const listShiftsMock = vi.fn();
const listAdminShiftsMock = vi.fn();
const listAdminShiftTypesMock = vi.fn();
const getProfileByIdMock = vi.fn();
// Event scope (ADR-132): a year with no event resolves to the annual path; the event-scope
// matrix lives in shifts-event-scope.test.ts.
const { activeYearMock, resolveScopeMock } = vi.hoisted(() => ({ activeYearMock: vi.fn(), resolveScopeMock: vi.fn() }));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYearMock }));
const { WRITE_TX } = vi.hoisted(() => ({ WRITE_TX: { tx: "shift-write" } }));
// Shift writes run their window check and the write in one transaction; the tx is a sentinel here.
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: vi.fn((work: (tx: unknown) => Promise<unknown>) => work(WRITE_TX)) },
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
}));
// The archived-event check for id-keyed shift writes (ADR-128/132); writable unless a test says not.
const { assertEventWritableMock } = vi.hoisted(() => ({ assertEventWritableMock: vi.fn() }));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: assertEventWritableMock }));
// The org FOR KEY SHARE lock a shift PATCH takes first; the tx is a sentinel, so stub the lock.
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: vi.fn() }));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listShifts: listShiftsMock,
    listAdminShifts: listAdminShiftsMock,
    listAdminShiftTypes: listAdminShiftTypesMock,
    getShiftById: getShiftByIdMock,
    createShift: createShiftMock,
    updateShift: updateShiftMock,
    setShiftPublished: setShiftPublishedMock,
    deleteShift: deleteShiftMock,
    assignMemberToShift: assignMemberToShiftMock,
    getProfileById: getProfileByIdMock,
  };
});

// Non-admin self-signup uses embed-parity signUpForShift (waitlist when full).
vi.mock("@playa-os/portal-data/shifts/signup", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/shifts/signup")>()),
  signUpForShift: (...args: unknown[]) => signUpForShiftMock(...args),
  cancelShiftSignup: vi.fn(),
}));

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { shiftsRouter } = await import("../shifts");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asInactiveAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import(
  "./member-token-helpers"
);
const { encodeCursor, decodeCursor } = await import("../../../lib/cursor");
const { cancelShiftSignup } = await import("@playa-os/portal-data/shifts/signup");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");

/** A db whose only signup belongs to another member, on a shift of a draft event. */
function draftEventForeignSignupDb() {
  const db = {
    query: {
      shiftSignups: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: "signup-1", userId: "someone-else", shiftId: "shift-1", eventId: "event-1" }),
      },
      events: { findFirst: vi.fn().mockResolvedValue({ status: "draft" }) },
    },
    execute: vi
      .fn()
      .mockResolvedValue([
        { id: "shift-1", event_id: "event-1", shift_date: "2026-08-25", start_time: "09:00", max_slots: 6 },
      ]),
    delete: vi.fn(),
    transaction: <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  return db;
}

shiftsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const SHIFT_ID = "33333333-3333-4333-8333-333333333333";
const SHIFT_TYPE_ID = "44444444-4444-4444-8444-444444444444";
const MEMBER_ID = "55555555-5555-4555-8555-555555555555";
const SIGNUP_ID = "66666666-6666-6666-6666-666666666666";
const EVENT_ID = "77777777-7777-4777-8777-777777777777";

// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER, "Content-Type": "application/json" };

/** A full getShiftById-shaped row used by the serializer. */
function shiftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SHIFT_ID,
    orgId: ORG_ID,
    shiftDate: "2026-08-25",
    year: 2026,
    startTime: "09:00:00",
    endTime: "12:00:00",
    maxSlots: 6,
    isPublished: false,
    shiftType: { id: SHIFT_TYPE_ID, name: "Kitchen", description: null },
    shiftSignups: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  // Default: a key with the write scope (which implies read access here).
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["shifts:read", "shifts:write", "members:read"],
    plan: "free",
  });
  // Default: the assigned member belongs to the org (cross-tenant guard passes).
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID, orgId: ORG_ID });
  activeYearMock.mockResolvedValue({ year: 2026 });
  resolveScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  assertEventWritableMock.mockReset().mockResolvedValue(undefined);
});

describe("GET /shifts/admin", () => {
  it("returns planner projection with cursor pagination", async () => {
    listAdminShiftsMock.mockResolvedValue([
      {
        ...shiftRow(),
        notes: "Bring gloves",
        shiftType: { id: SHIFT_TYPE_ID, name: "Kitchen", description: null, durationHours: "3.00" },
        shiftSignups: [
          {
            id: SIGNUP_ID,
            userId: MEMBER_ID,
            status: "signed_up",
            role: "volunteer",
            forceAssigned: true,
            canceledAt: null,
            waitlistedAt: null,
            member: { id: MEMBER_ID, name: "Member", dietaryRestrictions: ["nuts"] },
          },
        ],
      },
    ]);
    const res = await shiftsRouter.request("/shifts/admin?year=2026&limit=1", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      data: [
        { notes: "Bring gloves", shiftSignups: [{ forceAssigned: true, member: { dietaryRestrictions: ["nuts"] } }] },
      ],
    });
    expect(listAdminShiftsMock).toHaveBeenCalledWith(ORG_ID, { year: 2026, eventId: null, limit: 2, offset: 0 });
  });

  it("requires members:read", async () => {
    withScopes(["shifts:read"]);
    const res = await shiftsRouter.request("/shifts/admin", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listAdminShiftsMock).not.toHaveBeenCalled();
  });

  it("requires an admin member token", async () => {
    const noToken = await shiftsRouter.request("/shifts/admin", { headers: ORG_KEY_ONLY });
    expect(noToken.status).toBe(401);
    asMember();
    const member = await shiftsRouter.request("/shifts/admin", { headers: AUTH_HEADER });
    expect(member.status).toBe(403);
    asInactiveAdmin();
    const inactiveAdmin = await shiftsRouter.request("/shifts/admin", { headers: AUTH_HEADER });
    expect(inactiveAdmin.status).toBe(403);
    expect(listAdminShiftsMock).not.toHaveBeenCalled();
  });
});

describe("GET /shifts/types", () => {
  it("returns org shift types and duration", async () => {
    listAdminShiftTypesMock.mockResolvedValue([
      { id: SHIFT_TYPE_ID, name: "Kitchen", description: null, durationHours: "3.00" },
    ]);
    const res = await shiftsRouter.request("/shifts/types", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { id: SHIFT_TYPE_ID, name: "Kitchen", description: null, durationHours: "3.00" },
    ]);
    expect(listAdminShiftTypesMock).toHaveBeenCalledWith(ORG_ID);
  });
});

/** Override the scopes for a single request. */
function withScopes(scopes: string[]) {
  validateApiKeyMock.mockResolvedValueOnce({
    orgId: ORG_ID,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes,
    plan: "free",
  });
}

describe("POST /shifts (create)", () => {
  it("creates a shift and returns 201", async () => {
    createShiftMock.mockResolvedValue(shiftRow());
    const res = await shiftsRouter.request("/shifts", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ shiftTypeId: SHIFT_TYPE_ID, shiftDate: "2026-08-25", year: 2026 }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe(SHIFT_ID);
    expect(createShiftMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ shiftTypeId: SHIFT_TYPE_ID }),
      WRITE_TX,
    );
  });

  it("rejects a key without the shifts:write scope (403)", async () => {
    withScopes(["shifts:read"]);
    const res = await shiftsRouter.request("/shifts", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ shiftTypeId: SHIFT_TYPE_ID, shiftDate: "2026-08-25", year: 2026 }),
    });
    expect(res.status).toBe(403);
    expect(createShiftMock).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid body", async () => {
    const res = await shiftsRouter.request("/shifts", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ shiftDate: "2026-08-25" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("PATCH /shifts/:id (update)", () => {
  it("updates a shift and returns 200", async () => {
    updateShiftMock.mockResolvedValue(shiftRow({ maxSlots: 10 }));
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ maxSlots: 10 }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.maxSlots).toBe(10);
    expect(updateShiftMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, { maxSlots: 10 }, WRITE_TX);
  });

  it("returns 404 when the shift is not in this org", async () => {
    updateShiftMock.mockResolvedValue(undefined);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ maxSlots: 10 }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects a key without the shifts:write scope (403)", async () => {
    withScopes(["shifts:read"]);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ maxSlots: 10 }),
    });
    expect(res.status).toBe(403);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });
});

describe("POST /shifts/:id/publish + /unpublish", () => {
  it("publishes a shift (200, isPublished=true)", async () => {
    setShiftPublishedMock.mockResolvedValue(shiftRow({ isPublished: true }));
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/publish`, { method: "POST", headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect((await res.json()).isPublished).toBe(true);
    expect(setShiftPublishedMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, true);
  });

  it("unpublishes a shift (200, isPublished=false)", async () => {
    setShiftPublishedMock.mockResolvedValue(shiftRow({ isPublished: false }));
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/unpublish`, { method: "POST", headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect((await res.json()).isPublished).toBe(false);
    expect(setShiftPublishedMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, false);
  });

  it("returns 404 publishing a shift from another org", async () => {
    setShiftPublishedMock.mockResolvedValue(undefined);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/publish`, { method: "POST", headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });

  it("rejects publish without the shifts:write scope (403)", async () => {
    withScopes(["shifts:read"]);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/publish`, { method: "POST", headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(setShiftPublishedMock).not.toHaveBeenCalled();
  });
});

describe("DELETE /shifts/:id", () => {
  it("deletes a shift and returns 200", async () => {
    deleteShiftMock.mockResolvedValue(true);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, { method: "DELETE", headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: SHIFT_ID, deleted: true });
    expect(deleteShiftMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID);
  });

  it("returns 404 deleting a shift from another org", async () => {
    deleteShiftMock.mockResolvedValue(false);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, { method: "DELETE", headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });

  it("rejects delete without the shifts:write scope (403)", async () => {
    withScopes(["shifts:read"]);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, { method: "DELETE", headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(deleteShiftMock).not.toHaveBeenCalled();
  });
});

describe("POST /shifts/:id/assign", () => {
  it("assigns a member and returns 201", async () => {
    assignMemberToShiftMock.mockResolvedValue({ id: SIGNUP_ID });
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID, role: "lead" }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: SIGNUP_ID, shiftId: SHIFT_ID, memberId: MEMBER_ID });
    expect(assignMemberToShiftMock).toHaveBeenCalledWith({
      orgId: ORG_ID,
      shiftId: SHIFT_ID,
      userId: MEMBER_ID,
      assignedByUserId: SELF_PROFILE_ID,
      role: "lead",
    });
    expect(signUpForShiftMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the shift is not in this org", async () => {
    assignMemberToShiftMock.mockRejectedValue(new Error("Shift not found"));
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 when the member is not in this org (cross-tenant guard)", async () => {
    getProfileByIdMock.mockResolvedValueOnce(undefined);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(404);
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();
  });

  it("returns 409 when the shift is full", async () => {
    assignMemberToShiftMock.mockRejectedValue(new Error("Shift is full"));
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(409);
  });

  it("403s when an inactive admin force-assigns another member", async () => {
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asInactiveAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID, role: "lead" }),
    });
    expect(res.status).toBe(403);
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();
    expect(signUpForShiftMock).not.toHaveBeenCalled();
  });

  it("rejects assign without the shifts:write scope (403)", async () => {
    withScopes(["shifts:read"]);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(403);
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();
  });
});

describe("GET /shifts/:id/roster", () => {
  it("returns signups + coverage stats (200)", async () => {
    getShiftByIdMock.mockResolvedValue(
      shiftRow({
        maxSlots: 4,
        shiftSignups: [
          { id: "s1", userId: "u1", status: "confirmed", role: "lead" },
          { id: "s2", userId: "u2", status: "confirmed", role: "volunteer" },
        ],
      }),
    );
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/roster`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      shiftId: SHIFT_ID,
      capacity: 4,
      filled: 2,
      slotsRemaining: 2,
      signups: [
        { id: "s1", userId: "u1", status: "confirmed", role: "lead" },
        { id: "s2", userId: "u2", status: "confirmed", role: "volunteer" },
      ],
    });
    expect(getShiftByIdMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID);
  });

  it("reports the effective six-slot self-service capacity for a stored null", async () => {
    getShiftByIdMock.mockResolvedValue(shiftRow({ maxSlots: null, shiftSignups: [] }));
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/roster`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.capacity).toBe(6);
    expect(body.slotsRemaining).toBe(6);
  });

  it.each([null, 4, 0])(
    "counts only occupying members against the public roster capacity (stored: %s)",
    async (maxSlots) => {
      getShiftByIdMock.mockResolvedValue(
        shiftRow({
          maxSlots,
          shiftSignups: [
            {
              id: "active",
              userId: "u1",
              status: "signed_up",
              role: "volunteer",
              canceledAt: null,
              waitlistedAt: null,
            },
            {
              id: "queued",
              userId: "u2",
              status: "signed_up",
              role: "volunteer",
              canceledAt: null,
              waitlistedAt: "2026-08-01",
            },
            {
              id: "canceled",
              userId: "u3",
              status: "signed_up",
              role: "volunteer",
              canceledAt: "2026-08-01",
              waitlistedAt: null,
            },
          ],
        }),
      );
      const response = await shiftsRouter.request(`/shifts/${SHIFT_ID}/roster`, { headers: AUTH_HEADER });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        capacity: maxSlots ?? 6,
        filled: 1,
        slotsRemaining: Math.max(0, (maxSlots ?? 6) - 1),
      });
    },
  );

  it("returns 404 for a shift in another org", async () => {
    getShiftByIdMock.mockResolvedValue(undefined);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/roster`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });

  it("rejects roster without the shifts:write scope (403)", async () => {
    withScopes(["shifts:read"]);
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/roster`, { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getShiftByIdMock).not.toHaveBeenCalled();
  });
});

describe("GET /shifts (list)", () => {
  it("returns a { data, nextCursor } envelope", async () => {
    listShiftsMock.mockResolvedValue([shiftRow()]);
    const res = await shiftsRouter.request("/shifts", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.nextCursor).toBeNull();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toBe(SHIFT_ID);
  });

  it("emits a nextCursor and trims the +1 row when more pages exist", async () => {
    listShiftsMock.mockResolvedValue([shiftRow(), shiftRow(), shiftRow()]);
    const res = await shiftsRouter.request("/shifts?limit=2", { headers: AUTH_HEADER });
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(decodeCursor(body.nextCursor)).toBe(2);
    expect(listShiftsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ limit: 3, offset: 0 }));
  });

  it("decodes the cursor into the query offset", async () => {
    listShiftsMock.mockResolvedValue([]);
    await shiftsRouter.request(`/shifts?limit=10&cursor=${encodeCursor(20)}`, { headers: AUTH_HEADER });
    expect(listShiftsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ limit: 11, offset: 20 }));
  });

  it("converts openOnly=true to a boolean; ?openOnly=false does not filter", async () => {
    listShiftsMock.mockResolvedValue([]);
    await shiftsRouter.request("/shifts?openOnly=true", { headers: AUTH_HEADER });
    expect(listShiftsMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ openOnly: true, nullCapacityDefault: 6 }),
    );
    listShiftsMock.mockClear();
    await shiftsRouter.request("/shifts?openOnly=false", { headers: AUTH_HEADER });
    expect(listShiftsMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ openOnly: false }));
  });

  it("rejects a non-boolean openOnly value with 400", async () => {
    const res = await shiftsRouter.request("/shifts?openOnly=maybe", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
  });

  it("returns 403 without the shifts:read scope", async () => {
    withScopes([]);
    const res = await shiftsRouter.request("/shifts", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("member scoping (PLA-1195)", () => {
  it("GET /shifts stays org-level: an org key alone is enough", async () => {
    listShiftsMock.mockResolvedValueOnce([]);
    const res = await shiftsRouter.request("/shifts", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
  });

  it("POST /shifts/:id/assign returns 401 with an org key but no member token", async () => {
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });
    expect(res.status).toBe(401);
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();
  });

  it("lets a non-admin member sign themselves up as a regular signup (never force-assigned), but not someone else", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG_ID });
    signUpForShiftMock.mockResolvedValue({ ok: true, value: { signupId: SIGNUP_ID, waitlisted: false } });
    const self = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: SELF_PROFILE_ID, role: "lead" }),
    });
    expect(self.status).toBe(201);
    expect(await self.json()).toEqual({
      id: SIGNUP_ID,
      shiftId: SHIFT_ID,
      memberId: SELF_PROFILE_ID,
      waitlisted: false,
    });
    expect(signUpForShiftMock).toHaveBeenCalledWith({
      db: expect.anything(),
      orgId: ORG_ID,
      userId: SELF_PROFILE_ID,
      shiftId: SHIFT_ID,
      role: "lead",
    });
    // The admin force-assign helper stamps forceAssigned=true; a self-signup must not use it.
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();

    const other = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: OTHER_PROFILE_ID }),
    });
    expect(other.status).toBe(403);
    expect(signUpForShiftMock).toHaveBeenCalledTimes(1);
  });

  it("returns waitlisted:true with 200 when the shift is full", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG_ID });
    signUpForShiftMock.mockResolvedValue({ ok: true, value: { signupId: SIGNUP_ID, waitlisted: true } });
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: SELF_PROFILE_ID }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ waitlisted: true, id: SIGNUP_ID });
  });

  it("maps signUpForShift shift_not_found onto 404", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG_ID });
    signUpForShiftMock.mockResolvedValue({ ok: false, code: "shift_not_found", error: "Shift not found" });
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(404);
  });

  it.each([
    ["already_signed_up", 409],
    ["already_started", 400],
    ["not_published", 400],
  ] as const)("maps signUpForShift %s onto %i", async (code, status) => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG_ID });
    signUpForShiftMock.mockResolvedValue({ ok: false, code, error: code });
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: SELF_PROFILE_ID }),
    });
    expect(res.status).toBe(status);
  });
});

describe("archived-event shift writes answer 403 EVENT_READ_ONLY (ADR-128/132)", () => {
  const READ_ONLY = "This event is archived and its shifts are read-only";
  const CANCEL_SIGNUP_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

  it("refuses a self-signup on an archived event with EVENT_READ_ONLY, not FORBIDDEN", async () => {
    // Arrange
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG_ID });
    signUpForShiftMock.mockResolvedValue({ ok: false, code: "event_read_only", error: READ_ONLY });

    // Act
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: READ_ONLY, code: "EVENT_READ_ONLY" });
  });

  // The event path's gates on a shift-id-addressed self-signup (playa-0i3qp.11.70).
  it.each([
    ["feature_disabled", 403],
    ["attendance_required", 400],
    ["outside_attendance", 400],
  ] as const)("maps a %s self-signup refusal to %i", async (code, status) => {
    // Arrange
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG_ID });
    signUpForShiftMock.mockResolvedValue({ ok: false, code, error: "gate" });

    // Act
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    // Assert
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: "gate" });
  });

  it("refuses a cancel on an archived event with EVENT_READ_ONLY", async () => {
    // Arrange
    asMember();
    vi.mocked(cancelShiftSignup).mockResolvedValueOnce({ ok: false, code: "event_read_only", error: READ_ONLY });

    // Act
    const res = await shiftsRouter.request(`/shifts/signups/${CANCEL_SIGNUP_ID}`, {
      method: "DELETE",
      headers: AUTH_HEADER,
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: READ_ONLY, code: "EVENT_READ_ONLY" });
  });

  it("keeps another member's signup as FORBIDDEN", async () => {
    // Arrange
    asMember();
    vi.mocked(cancelShiftSignup).mockResolvedValueOnce({
      ok: false,
      code: "not_your_signup",
      error: "Not your signup",
    });

    // Act
    const res = await shiftsRouter.request(`/shifts/signups/${CANCEL_SIGNUP_ID}`, {
      method: "DELETE",
      headers: AUTH_HEADER,
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("archived-event admin shift writes by id answer 403 EVENT_READ_ONLY (ADR-128/132)", () => {
  /** The shift belongs to an event that assertEventWritable reports archived. */
  function archivedShift() {
    getShiftByIdMock.mockResolvedValueOnce(shiftRow({ eventId: EVENT_ID }));
    assertEventWritableMock.mockRejectedValue(new EventReadOnlyError(EVENT_ID));
  }

  it.each([
    { name: "publish", path: `/shifts/${SHIFT_ID}/publish`, method: "POST", write: setShiftPublishedMock },
    { name: "unpublish", path: `/shifts/${SHIFT_ID}/unpublish`, method: "POST", write: setShiftPublishedMock },
    { name: "delete", path: `/shifts/${SHIFT_ID}`, method: "DELETE", write: deleteShiftMock },
  ])("refuses $name on an archived event's shift before writing", async ({ path, method, write }) => {
    // Arrange
    archivedShift();

    // Act
    const res = await shiftsRouter.request(path, { method, headers: AUTH_HEADER });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(assertEventWritableMock).toHaveBeenCalledWith(expect.anything(), ORG_ID, EVENT_ID);
    expect(write).not.toHaveBeenCalled();
  });

  it("publishes a published event's shift", async () => {
    // Arrange
    getShiftByIdMock.mockResolvedValueOnce(shiftRow({ eventId: EVENT_ID }));
    setShiftPublishedMock.mockResolvedValue(shiftRow({ eventId: EVENT_ID, isPublished: true }));

    // Act
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/publish`, { method: "POST", headers: AUTH_HEADER });

    // Assert
    expect(res.status).toBe(200);
    expect(assertEventWritableMock).toHaveBeenCalledWith(expect.anything(), ORG_ID, EVENT_ID);
    expect(setShiftPublishedMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, true);
  });

  it("refuses a PATCH of an archived event's shift inside the write transaction", async () => {
    // Arrange
    archivedShift();

    // Act
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, {
      method: "PATCH",
      headers: AUTH_HEADER,
      body: JSON.stringify({ maxSlots: 10 }),
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(getShiftByIdMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, WRITE_TX);
    expect(assertEventWritableMock).toHaveBeenCalledWith(WRITE_TX, ORG_ID, EVENT_ID);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("refuses an admin assignment on an archived event with EVENT_READ_ONLY, not the catch-all 409", async () => {
    // Arrange
    archivedShift();

    // Act
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({ memberId: MEMBER_ID }),
    });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();
  });
});

describe("omitted memberId on POST /shifts/:id/assign (PLA-1195)", () => {
  it("signs up the acting member when memberId is omitted", async () => {
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG_ID });
    signUpForShiftMock.mockResolvedValue({ ok: true, value: { signupId: SIGNUP_ID, waitlisted: false } });
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(201);
    expect(signUpForShiftMock).toHaveBeenCalledWith(expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 400 when an admin omits memberId", async () => {
    const res = await shiftsRouter.request(`/shifts/${SHIFT_ID}/assign`, {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();
  });
});

describe("public shift self-service capacity metadata", () => {
  it.each([null, 4, 0])(
    "projects the canonical self-service capacity for list/update responses (stored: %s)",
    async (maxSlots) => {
      const row = shiftRow({ maxSlots });
      listShiftsMock.mockResolvedValue([row]);
      updateShiftMock.mockResolvedValue(row);
      const listed = await shiftsRouter.request("/shifts", { headers: AUTH_HEADER });
      const detail = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, {
        method: "PATCH",
        headers: AUTH_HEADER,
        body: JSON.stringify({ maxSlots: null }),
      });
      expect(listed.status).toBe(200);
      expect(detail.status).toBe(200);
      expect((await listed.json()).data[0]).toMatchObject({ maxSlots, selfSignupCapacity: maxSlots ?? 6 });
      expect(await detail.json()).toMatchObject({ maxSlots, selfSignupCapacity: maxSlots ?? 6 });
    },
  );
  it("preserves each signup's lifecycle evidence without adding duplicated occupancy counts", async () => {
    const signups = [
      { id: "active", userId: "one", status: "signed_up", role: null, canceledAt: null, waitlistedAt: null },
      {
        id: "canceled",
        userId: "two",
        status: "signed_up",
        role: null,
        canceledAt: "2026-08-01T00:00:00Z",
        waitlistedAt: null,
      },
      {
        id: "queued",
        userId: "three",
        status: "signed_up",
        role: null,
        canceledAt: null,
        waitlistedAt: "2026-08-01T00:00:00Z",
      },
    ];
    listShiftsMock.mockResolvedValue([shiftRow({ shiftSignups: signups })]);
    updateShiftMock.mockResolvedValue(shiftRow({ shiftSignups: signups }));
    getShiftByIdMock.mockResolvedValue(shiftRow({ shiftSignups: signups }));
    const listed = (await (await shiftsRouter.request("/shifts", { headers: AUTH_HEADER })).json()).data[0];
    const detail = await (
      await shiftsRouter.request(`/shifts/${SHIFT_ID}`, {
        method: "PATCH",
        headers: AUTH_HEADER,
        body: JSON.stringify({ maxSlots: null }),
      })
    ).json();
    expect(listed.shiftSignups).toEqual(signups);
    expect(detail.shiftSignups).toEqual(signups);
    const rosterResponse = await shiftsRouter.request(`/shifts/${SHIFT_ID}/roster`, { headers: AUTH_HEADER });
    expect(rosterResponse.status).toBe(200);
    expect((await rosterResponse.json()).signups).toEqual(signups);
    expect(listed).not.toHaveProperty("filled");
    expect(detail).not.toHaveProperty("filled");
  });
});

describe("server-owned self-service time windows", () => {
  it.each([
    ["2027-08-28", null, false],
    ["2027-08-29", null, true],
    ["2027-08-29", "09:00:00", false],
    ["2027-08-29", "09:01:00", true],
    ["2027-08-30", "00:00:00", true],
  ])(
    "exposes Pacific window for %s %s in list and mutation projection",
    async (shiftDate, startTime, selfServiceOpen) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-08-29T16:00:00Z"));
      try {
        const row = shiftRow({ shiftDate, startTime, isPublished: false });
        updateShiftMock.mockResolvedValue(row);
        listShiftsMock.mockResolvedValue([row]);
        getShiftByIdMock.mockResolvedValue(row);
        const listed = await shiftsRouter.request("/shifts", { headers: AUTH_HEADER });
        const detail = await shiftsRouter.request(`/shifts/${SHIFT_ID}`, {
          method: "PATCH",
          headers: AUTH_HEADER,
          body: JSON.stringify({ isPublished: false }),
        });
        expect(listed.status).toBe(200);
        expect(detail.status).toBe(200);
        expect((await listed.json()).data[0]).toMatchObject({ selfServiceOpen, isPublished: false });
        expect(await detail.json()).toMatchObject({ selfServiceOpen, isPublished: false });
      } finally {
        vi.useRealTimers();
      }
    },
  );
});

describe("DELETE /shifts/signups/:signupId", () => {
  it("answers another member's signup on a draft event as 404, not 403 (ADR-128)", async () => {
    asMember();
    const actual = await vi.importActual<typeof import("@playa-os/portal-data/shifts/signup")>(
      "@playa-os/portal-data/shifts/signup",
    );
    const db = draftEventForeignSignupDb();
    vi.mocked(cancelShiftSignup).mockImplementation((input) => actual.cancelShiftSignup({ ...input, db: db as never }));
    const res = await shiftsRouter.request("/shifts/signups/dddddddd-dddd-4ddd-8ddd-dddddddddddd", {
      method: "DELETE",
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(404);
    expect(db.delete).not.toHaveBeenCalled();
  });
});
