import { DrizzleQueryError } from "drizzle-orm/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Event scope on the shift schedule and CRUD routes (ADR-132, playa-0i3qp.11.3.5): GET /shifts,
 * GET /shifts/admin, POST /shifts, PATCH /shifts/{id}, plus the NOT_PARTICIPANT mapping on
 * POST /shifts/{id}/assign. Mirrors the payments-admin.test.ts scope mocks.
 */
const validateApiKeyMock = vi.fn();
const {
  activeYearMock,
  resolveScopeMock,
  listShiftsMock,
  listAdminShiftsMock,
  createShiftMock,
  updateShiftMock,
  assignMemberToShiftMock,
  signUpForShiftMock,
  getProfileByIdMock,
  getShiftByIdMock,
  loadParticipationMock,
  eventWindowMock,
  eventWritableMock,
  orgLockMock,
} = vi.hoisted(() => ({
  activeYearMock: vi.fn(),
  resolveScopeMock: vi.fn(),
  listShiftsMock: vi.fn(),
  listAdminShiftsMock: vi.fn(),
  createShiftMock: vi.fn(),
  updateShiftMock: vi.fn(),
  assignMemberToShiftMock: vi.fn(),
  signUpForShiftMock: vi.fn(),
  getProfileByIdMock: vi.fn(),
  getShiftByIdMock: vi.fn(),
  loadParticipationMock: vi.fn(),
  eventWindowMock: vi.fn(),
  eventWritableMock: vi.fn(),
  orgLockMock: vi.fn(),
}));

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYearMock }));
const { WRITE_TX, txEventMock } = vi.hoisted(() => {
  const txEventMock = vi.fn();
  return { txEventMock, WRITE_TX: { tx: "shift-write", query: { events: { findFirst: txEventMock } } } };
});
// Shift writes run their window check and the write in one transaction; the tx is a sentinel here,
// apart from the event row the PATCH year guard reads on it.
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: vi.fn((work: (tx: unknown) => Promise<unknown>) => work(WRITE_TX)) },
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
}));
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
    createShift: createShiftMock,
    updateShift: updateShiftMock,
    assignMemberToShift: assignMemberToShiftMock,
    getProfileById: getProfileByIdMock,
    getShiftById: getShiftByIdMock,
  };
});
vi.mock("@playa-os/portal-data/shifts/signup", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/shifts/signup")>()),
  signUpForShift: signUpForShiftMock,
  cancelShiftSignup: vi.fn(),
}));
vi.mock("@playa-os/portal-data/shifts/event-participation", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/shifts/event-participation")>()),
  loadShiftEventParticipation: loadParticipationMock,
}));
// The row-level archived-event check (ADR-128/132) on id-keyed writes; writable unless a test says not.
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: eventWritableMock }));
// The org FOR KEY SHARE lock a shift PATCH takes first (lock lattice: org, then event, then row).
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: orgLockMock }));
vi.mock("@playa-os/portal-data/shifts/event-window", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/shifts/event-window")>()),
  loadEventShiftWindow: eventWindowMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { shiftsRouter } = await import("../shifts");
const { errorHandler } = await import("../../../middleware/error-handler");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
shiftsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_EVENT_ID = "77777777-7777-4777-8777-777777777777";
const SHIFT_ID = "33333333-3333-4333-8333-333333333333";
const SHIFT_TYPE_ID = "44444444-4444-4444-8444-444444444444";
const MEMBER_ID = "55555555-5555-4555-8555-555555555555";
const event = { id: EVENT_ID, name: "Burn 2027", slug: "burn-2027", startDate: "2027-08-29", endDate: null };
const otherEvent = { ...event, id: OTHER_EVENT_ID, name: "Regional 2027", slug: "regional-2027" };
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };

function shiftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SHIFT_ID,
    orgId: ORG_ID,
    shiftDate: "2027-08-30",
    year: 2027,
    eventId: EVENT_ID,
    startTime: "09:00:00",
    endTime: "12:00:00",
    maxSlots: 6,
    notes: null,
    isPublished: true,
    shiftType: { id: SHIFT_TYPE_ID, name: "Kitchen", description: null },
    shiftSignups: [],
    ...overrides,
  };
}

const get = (path: string) => shiftsRouter.request(path, { headers });
const send = (method: string, path: string, body: unknown) =>
  shiftsRouter.request(path, { method, headers, body: JSON.stringify(body) });
const withScopes = (scopes: string[]) =>
  validateApiKeyMock.mockResolvedValue({ orgId: ORG_ID, keyId: "key", scopes, plan: "free" });
const eventRequired = () =>
  resolveScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event, otherEvent] });
/** Resolve each eventId to its own event, as the real resolver does. */
const resolveByEventId = () =>
  resolveScopeMock.mockImplementation(async ({ eventId }: { eventId?: string }) => ({
    status: "event",
    event: eventId === OTHER_EVENT_ID ? otherEvent : event,
  }));

beforeEach(() => {
  eventWindowMock.mockReset().mockResolvedValue(null);
  txEventMock.mockReset().mockResolvedValue({ id: EVENT_ID, startDate: "2027-08-29" });
  vi.clearAllMocks();
  asAdmin();
  withScopes(["shifts:read", "shifts:write", "members:read"]);
  activeYearMock.mockReset();
  activeYearMock.mockResolvedValue({ year: 2027 });
  resolveScopeMock.mockReset();
  resolveScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  listShiftsMock.mockResolvedValue([shiftRow()]);
  listAdminShiftsMock.mockResolvedValue([shiftRow()]);
  createShiftMock.mockResolvedValue(shiftRow());
  updateShiftMock.mockResolvedValue(shiftRow());
  getProfileByIdMock.mockResolvedValue({ id: MEMBER_ID, orgId: ORG_ID });
  getShiftByIdMock.mockReset();
  getShiftByIdMock.mockResolvedValue(shiftRow());
  loadParticipationMock.mockReset();
  loadParticipationMock.mockResolvedValue({ arrivalDate: null, departureDate: null, participates: true });
  eventWritableMock.mockReset().mockResolvedValue(undefined);
  orgLockMock.mockReset().mockResolvedValue(undefined);
});

const LISTS = [
  { path: "/shifts", read: listShiftsMock },
  { path: "/shifts/admin", read: listAdminShiftsMock },
] as const;

describe.each(LISTS)("GET $path event scope", ({ path, read }) => {
  it("reads only an explicit event and never consults the configured year", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    const response = await get(`${path}?eventId=${EVENT_ID}`);
    expect(response.status).toBe(200);
    expect(read).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }));
    expect(read.mock.calls[0][1]).not.toHaveProperty("year");
    expect(activeYearMock).not.toHaveBeenCalled();
    expect((await response.json()).data[0]).toMatchObject({ eventId: EVENT_ID, year: 2027 });
  });

  it("reads the single event a year-only request matches", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await get(`${path}?year=2027`)).status).toBe(200);
    expect(resolveScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2027, eventId: undefined });
    expect(read).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }));
  });

  it("reads the year's untagged shifts (event_id IS NULL) when the year has no event", async () => {
    expect((await get(`${path}?year=2026`)).status).toBe(200);
    expect(read).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ year: 2026, eventId: null }));
  });

  it("keeps the org-wide read with no scope params (Q1) and never resolves a year", async () => {
    expect((await get(path)).status).toBe(200);
    expect(resolveScopeMock).not.toHaveBeenCalled();
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(read.mock.calls[0][1]).not.toHaveProperty("eventId");
    expect(read.mock.calls[0][1]).not.toHaveProperty("year");
  });

  it("answers 409 EVENT_REQUIRED with candidates and reads nothing for an ambiguous year", async () => {
    eventRequired();
    const response = await get(`${path}?year=2027`);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "EVENT_REQUIRED",
      details: { year: 2027, candidates: [{ id: EVENT_ID }, { id: OTHER_EVENT_ID }] },
    });
    expect(read).not.toHaveBeenCalled();
  });

  it("answers 404 for an event outside the organization", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    expect((await get(`${path}?eventId=${EVENT_ID}`)).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it("answers 400 when year and eventId disagree", async () => {
    resolveScopeMock.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
    const response = await get(`${path}?eventId=${EVENT_ID}&year=2026`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(read).not.toHaveBeenCalled();
  });

  it("reads an undated event by eventId alone, without asking for a year", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    const response = await get(`${path}?eventId=${EVENT_ID}`);
    expect(response.status).toBe(200);
    expect(resolveScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: undefined, eventId: EVENT_ID });
    expect(read).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }));
    expect(read.mock.calls[0][1]).not.toHaveProperty("year");
    expect(activeYearMock).not.toHaveBeenCalled();
  });

  it("reads an undated event when a year is sent with eventId", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    expect((await get(`${path}?eventId=${EVENT_ID}&year=2027`)).status).toBe(200);
    expect(read).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }));
  });

  it("never mixes two events of the same year", async () => {
    resolveByEventId();
    await get(`${path}?eventId=${EVENT_ID}`);
    await get(`${path}?eventId=${OTHER_EVENT_ID}`);
    expect(read.mock.calls.map(([, filters]) => filters.eventId)).toEqual([EVENT_ID, OTHER_EVENT_ID]);
  });

  it.each(["eventId=not-a-uuid", "year=1999"])("rejects %s with the standard 400 envelope", async (query) => {
    const response = await get(`${path}?${query}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION", details: { fields: expect.any(Object) } });
    expect(resolveScopeMock).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });
});

describe("GET /shifts/admin authorization", () => {
  it("rejects a non-admin before resolving any event", async () => {
    asMember();
    expect((await get(`/shifts/admin?eventId=${EVENT_ID}`)).status).toBe(403);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });

  it("rejects a key without members:read before resolving any event", async () => {
    withScopes(["shifts:read"]);
    expect((await get(`/shifts/admin?eventId=${EVENT_ID}`)).status).toBe(403);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });
});

describe("POST /shifts event scope", () => {
  const base = { shiftTypeId: SHIFT_TYPE_ID, shiftDate: "2027-08-30", year: 2027 };
  const create = (body: Record<string, unknown>) => send("POST", "/shifts", body);

  it("tags the shift with an explicit event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    const response = await create({ ...base, eventId: EVENT_ID });
    expect(response.status).toBe(201);
    expect(resolveScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2027, eventId: EVENT_ID });
    expect(createShiftMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ year: 2027, eventId: EVENT_ID }),
      WRITE_TX,
    );
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({ eventId: EVENT_ID });
  });

  it("rejects a date outside the event's window, main dates plus phases (playa-0i3qp.5)", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    eventWindowMock.mockResolvedValue({ startDate: "2027-08-25", endDate: "2027-09-02" });
    const response = await create({ ...base, shiftDate: "2027-09-03", eventId: EVENT_ID });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { shiftDate: "Outside the event dates" } },
    });
    expect(eventWindowMock).toHaveBeenCalledWith(expect.anything(), ORG_ID, EVENT_ID);
    expect(createShiftMock).not.toHaveBeenCalled();
    expect((await create({ ...base, shiftDate: "2027-08-25", eventId: EVENT_ID })).status).toBe(201);
  });

  it("tags the shift with the single event a year matches", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    expect((await create(base)).status).toBe(201);
    expect(createShiftMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }), WRITE_TX);
  });

  it("creates an annual (untagged) shift for a year with no event", async () => {
    createShiftMock.mockResolvedValue(shiftRow({ year: 2026, shiftDate: "2026-08-30", eventId: null }));
    const response = await create({ ...base, year: 2026, shiftDate: "2026-08-30" });
    expect(response.status).toBe(201);
    expect(createShiftMock).toHaveBeenCalledWith(
      ORG_ID,
      expect.objectContaining({ year: 2026, eventId: null }),
      WRITE_TX,
    );
    expect(await response.json()).toMatchObject({ eventId: null });
  });

  it("still requires year and never falls back to the configured year or the clock", async () => {
    const { year: _year, ...withoutYear } = base;
    expect((await create({ ...withoutYear, eventId: EVENT_ID })).status).toBe(400);
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(createShiftMock).not.toHaveBeenCalled();
  });

  it("answers 409 EVENT_REQUIRED and writes nothing for an ambiguous year", async () => {
    eventRequired();
    const response = await create(base);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(createShiftMock).not.toHaveBeenCalled();
  });

  it("answers 404 for a foreign event and 400 for a year/event mismatch", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    expect((await create({ ...base, eventId: EVENT_ID })).status).toBe(404);
    resolveScopeMock.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
    expect((await create({ ...base, year: 2026, eventId: EVENT_ID })).status).toBe(400);
    expect(createShiftMock).not.toHaveBeenCalled();
  });

  it("rejects a shiftDate outside the event year (Q2)", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    const response = await create({ ...base, shiftDate: "2028-01-02", eventId: EVENT_ID });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { shiftDate: expect.any(String) } },
    });
    expect(createShiftMock).not.toHaveBeenCalled();
  });

  it("checks the write scope before resolving any event", async () => {
    withScopes(["shifts:read"]);
    expect((await create({ ...base, eventId: EVENT_ID })).status).toBe(403);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId with the standard 400 envelope", async () => {
    const response = await create({ ...base, eventId: "nope" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { eventId: expect.any(String) } },
    });
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });
});

describe("PATCH /shifts/{id} event guard", () => {
  const patch = (body: Record<string, unknown>) => send("PATCH", `/shifts/${SHIFT_ID}`, body);

  it("keeps an unguarded update unscoped", async () => {
    expect((await patch({ maxSlots: 8 })).status).toBe(200);
    expect(updateShiftMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, { maxSlots: 8 }, WRITE_TX);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });

  it("passes the event as a guard and never writes event_id (Q4)", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    const response = await patch({ maxSlots: 8, eventId: EVENT_ID });
    expect(response.status).toBe(200);
    expect(updateShiftMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, { maxSlots: 8 }, WRITE_TX, {
      expectedEventId: EVENT_ID,
    });
    expect(activeYearMock).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({ eventId: EVENT_ID });
  });

  it("answers 404 when the shift belongs to another event, without writing", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event: otherEvent });
    expect((await patch({ notes: "x", eventId: OTHER_EVENT_ID })).status).toBe(404);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("answers 404 when the shift moved event between the read and the write lock", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    updateShiftMock.mockResolvedValue(undefined);
    expect((await patch({ notes: "x", eventId: EVENT_ID })).status).toBe(404);
    expect(updateShiftMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, { notes: "x" }, WRITE_TX, {
      expectedEventId: EVENT_ID,
    });
  });

  it("answers 404 for a foreign event without writing", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    expect((await patch({ notes: "x", eventId: EVENT_ID })).status).toBe(404);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("answers 400 when a year change disagrees with the guarding event", async () => {
    resolveScopeMock.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
    expect((await patch({ year: 2026, eventId: EVENT_ID })).status).toBe(400);
    expect(resolveScopeMock).toHaveBeenCalledWith({ orgId: ORG_ID, year: 2026, eventId: EVENT_ID });
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("checks the write scope before resolving any event", async () => {
    withScopes(["shifts:read"]);
    expect((await patch({ notes: "x", eventId: EVENT_ID })).status).toBe(403);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });
});

describe("archived-event shift writes by scope answer 403 EVENT_READ_ONLY (ADR-128/132)", () => {
  const base = { shiftTypeId: SHIFT_TYPE_ID, shiftDate: "2027-08-30", year: 2027 };
  const archived = { ...event, status: "archived" };

  it.each([
    ["an explicit archived event", { ...base, eventId: EVENT_ID }],
    ["a year whose only event is archived", base],
  ])("refuses POST /shifts into %s without writing", async (_label, body) => {
    // Arrange
    resolveScopeMock.mockResolvedValue({ status: "event", event: archived });

    // Act
    const response = await send("POST", "/shifts", body);

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(createShiftMock).not.toHaveBeenCalled();
  });

  it("refuses POST /shifts for a year whose candidates are all archived", async () => {
    // Arrange
    resolveScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [archived, { ...otherEvent, status: "archived" }],
    });

    // Act
    const response = await send("POST", "/shifts", base);

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(createShiftMock).not.toHaveBeenCalled();
  });

  it("creates a shift in a published event", async () => {
    // Arrange
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "published" } });

    // Act
    const response = await send("POST", "/shifts", { ...base, eventId: EVENT_ID });

    // Assert
    expect(response.status).toBe(201);
    expect(createShiftMock).toHaveBeenCalledWith(ORG_ID, expect.objectContaining({ eventId: EVENT_ID }), WRITE_TX);
  });

  it("refuses a PATCH guarded by an archived event without writing", async () => {
    // Arrange
    resolveScopeMock.mockResolvedValue({ status: "event", event: archived });
    eventWritableMock.mockRejectedValue(new EventReadOnlyError(EVENT_ID));

    // Act
    const response = await send("PATCH", `/shifts/${SHIFT_ID}`, { maxSlots: 8, eventId: EVENT_ID });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("checks a guarded PATCH's own shift row in the write transaction", async () => {
    // Arrange
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "published" } });

    // Act
    const response = await send("PATCH", `/shifts/${SHIFT_ID}`, { maxSlots: 8, eventId: EVENT_ID });

    // Assert
    expect(response.status).toBe(200);
    expect(eventWritableMock).toHaveBeenCalledWith(WRITE_TX, ORG_ID, EVENT_ID);
  });

  it.each([
    ["a missing shift", undefined],
    ["a shift in another event", shiftRow({ eventId: OTHER_EVENT_ID })],
  ])("answers 404, not 403, for %s under an archived guard", async (_label, row) => {
    // Arrange
    resolveScopeMock.mockResolvedValue({ status: "event", event: archived });
    getShiftByIdMock.mockResolvedValue(row);
    eventWritableMock.mockRejectedValue(new EventReadOnlyError(EVENT_ID));

    // Act
    const response = await send("PATCH", `/shifts/${SHIFT_ID}`, { maxSlots: 8, eventId: EVENT_ID });

    // Assert
    expect(response.status).toBe(404);
    expect(eventWritableMock).not.toHaveBeenCalled();
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it.each([
    ["an unguarded", { maxSlots: 8 }],
    ["a guarded", { maxSlots: 8, eventId: EVENT_ID }],
  ])("locks the org before the event and the event before the shift on %s PATCH", async (_label, body) => {
    // Arrange
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...event, status: "published" } });

    // Act
    const response = await send("PATCH", `/shifts/${SHIFT_ID}`, body);

    // Assert
    expect(response.status).toBe(200);
    expect(orgLockMock).toHaveBeenCalledWith(WRITE_TX, ORG_ID);
    const [orgLock] = orgLockMock.mock.invocationCallOrder;
    const [eventLock] = eventWritableMock.mock.invocationCallOrder;
    const [shiftLock] = updateShiftMock.mock.invocationCallOrder;
    expect(orgLock).toBeLessThan(eventLock);
    expect(eventLock).toBeLessThan(shiftLock);
  });

  it("refuses an admin assignment on an archived event before the participation check", async () => {
    // Arrange
    eventWritableMock.mockRejectedValue(new EventReadOnlyError(EVENT_ID));

    // Act
    const response = await send("POST", `/shifts/${SHIFT_ID}/assign`, { memberId: MEMBER_ID });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
    expect(loadParticipationMock).not.toHaveBeenCalled();
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();
  });
});

describe("PATCH /shifts/{id} keeps an event shift in its event year (Q2)", () => {
  const patch = (body: Record<string, unknown>) => send("PATCH", `/shifts/${SHIFT_ID}`, body);

  it("rejects moving a tagged shift's date out of the event year without eventId", async () => {
    resolveByEventId();
    const response = await patch({ shiftDate: "2028-08-30" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { shiftDate: expect.any(String) } },
    });
    expect(getShiftByIdMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, WRITE_TX);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("rejects moving a tagged shift's year and date out of the event year without eventId", async () => {
    resolveByEventId();
    const response = await patch({ shiftDate: "2028-08-30", year: 2028 });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { shiftDate: expect.any(String), year: expect.any(String) } },
    });
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("rejects a year-only change that leaves the date and year disagreeing", async () => {
    resolveByEventId();
    expect((await patch({ year: 2028 })).status).toBe(400);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("rejects moving a tagged shift out of the event year with eventId", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event });
    const response = await patch({ shiftDate: "2028-08-30", eventId: EVENT_ID });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { shiftDate: expect.any(String) } },
    });
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("answers 404 when the guarding event is not the shift's event, without writing", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event: otherEvent });
    expect((await patch({ shiftDate: "2027-08-31", eventId: OTHER_EVENT_ID })).status).toBe(404);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("accepts an in-year date change, with and without eventId, and never writes event_id", async () => {
    resolveByEventId();
    expect((await patch({ shiftDate: "2027-08-31" })).status).toBe(200);
    expect(updateShiftMock).toHaveBeenLastCalledWith(SHIFT_ID, ORG_ID, { shiftDate: "2027-08-31" }, WRITE_TX);
    expect((await patch({ shiftDate: "2027-08-31", year: 2027, eventId: EVENT_ID })).status).toBe(200);
    expect(updateShiftMock).toHaveBeenLastCalledWith(
      SHIFT_ID,
      ORG_ID,
      { shiftDate: "2027-08-31", year: 2027 },
      WRITE_TX,
      { expectedEventId: EVENT_ID },
    );
  });

  it("rejects a date change outside the event window without writing (playa-0i3qp.5)", async () => {
    resolveByEventId();
    eventWindowMock.mockResolvedValue({ startDate: "2027-08-25", endDate: "2027-09-02" });
    expect((await patch({ shiftDate: "2027-08-20" })).status).toBe(400);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });

  it("answers a capacity below the seated signups as 400 VALIDATION (playa-0i3qp.5)", async () => {
    const { ShiftCapacityBelowSignupsError } = await import("@playa-os/db");
    updateShiftMock.mockRejectedValueOnce(new ShiftCapacityBelowSignupsError(4, 3));
    const response = await patch({ maxSlots: 3 });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
  });

  it("takes the shift's year for an undated event, so date and year must still agree", async () => {
    resolveScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    txEventMock.mockResolvedValue({ id: EVENT_ID, startDate: null });
    expect((await patch({ shiftDate: "2027-09-01" })).status).toBe(200);
    expect((await patch({ shiftDate: "2028-09-01" })).status).toBe(400);
  });

  it("reads a tagged shift's event on the write transaction, not a second connection", async () => {
    expect((await patch({ shiftDate: "2027-08-31" })).status).toBe(200);
    expect(txEventMock).toHaveBeenCalledTimes(1);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });

  it("leaves an untagged shift's date and year free to change", async () => {
    getShiftByIdMock.mockResolvedValue(shiftRow({ eventId: null }));
    expect((await patch({ shiftDate: "2028-08-30", year: 2028 })).status).toBe(200);
    expect(updateShiftMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID, { shiftDate: "2028-08-30", year: 2028 }, WRITE_TX);
    expect(resolveScopeMock).not.toHaveBeenCalled();
  });

  it("answers 404 for a shift outside the organization before writing", async () => {
    getShiftByIdMock.mockResolvedValue(undefined);
    expect((await patch({ shiftDate: "2027-08-31" })).status).toBe(404);
    expect(updateShiftMock).not.toHaveBeenCalled();
  });
});

describe("POST /shifts/{id}/assign for a non-participant (Q5)", () => {
  const assign = (body: Record<string, unknown>) => send("POST", `/shifts/${SHIFT_ID}/assign`, body);
  const participationFk = () =>
    new DrizzleQueryError(
      "insert into shift_signups",
      [],
      Object.assign(new Error("violates foreign key constraint"), {
        code: "23503",
        constraint_name: "shift_signups_participation_same_event_fkey",
      }),
    );

  it("maps an admin assignment the participation FK rejects to 403 NOT_PARTICIPANT", async () => {
    assignMemberToShiftMock.mockRejectedValue(participationFk());
    const response = await assign({ memberId: MEMBER_ID });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "NOT_PARTICIPANT" });
  });

  it("maps a member self-signup the participation FK rejects to 403 NOT_PARTICIPANT", async () => {
    asMember();
    getProfileByIdMock.mockResolvedValue({ id: SELF_PROFILE_ID, orgId: ORG_ID });
    signUpForShiftMock.mockResolvedValue({ ok: false, code: "not_participant", error: "not a participant" });
    const response = await assign({});
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "NOT_PARTICIPANT" });
  });

  // loadShiftEventParticipation folds both into participates=false (status pending, or attendance not_attending).
  it.each(["pending", "not_attending"])("403s an admin assignment of a %s participant before writing", async () => {
    loadParticipationMock.mockResolvedValue({ arrivalDate: null, departureDate: null, participates: false });
    const response = await assign({ memberId: MEMBER_ID });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "NOT_PARTICIPANT" });
    expect(loadParticipationMock).toHaveBeenCalledWith(expect.anything(), ORG_ID, EVENT_ID, MEMBER_ID);
    expect(getShiftByIdMock).toHaveBeenCalledWith(SHIFT_ID, ORG_ID);
    expect(assignMemberToShiftMock).not.toHaveBeenCalled();
  });

  it("assigns a confirmed participant to an event shift (201)", async () => {
    assignMemberToShiftMock.mockResolvedValue({ id: "signup-1" });
    const response = await assign({ memberId: MEMBER_ID });
    expect(response.status).toBe(201);
    expect(loadParticipationMock).toHaveBeenCalledWith(expect.anything(), ORG_ID, EVENT_ID, MEMBER_ID);
    expect(assignMemberToShiftMock).toHaveBeenCalledOnce();
  });

  it("skips the participation check for an untagged shift", async () => {
    getShiftByIdMock.mockResolvedValue(shiftRow({ eventId: null }));
    assignMemberToShiftMock.mockResolvedValue({ id: "signup-1" });
    expect((await assign({ memberId: MEMBER_ID })).status).toBe(201);
    expect(loadParticipationMock).not.toHaveBeenCalled();
  });

  it("keeps other assignment failures a 409 conflict", async () => {
    assignMemberToShiftMock.mockRejectedValue(new Error("Shift is full"));
    expect((await assign({ memberId: MEMBER_ID })).status).toBe(409);
  });
});

describe("OpenAPI 409 bodies for shift writes", () => {
  it.each([
    ["/shifts", "post"],
    ["/shifts/{id}", "patch"],
  ] as const)("documents both CONFLICT and EVENT_REQUIRED for %s %s", (path, method) => {
    const doc = shiftsRouter.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "t", version: "1" } });
    const schema = doc.paths?.[path]?.[method]?.responses?.["409"];
    const body = JSON.stringify(schema);
    expect(body).toContain("anyOf");
    expect(body).toContain("ShiftError");
    expect(body).toContain("EventRequiredError");
  });

  it("answers a failed create with 409 CONFLICT, the ShiftError branch", async () => {
    resolveScopeMock.mockResolvedValue({ status: "annual", year: 2027 });
    createShiftMock.mockResolvedValue(undefined);
    const response = await send("POST", "/shifts", {
      shiftTypeId: SHIFT_TYPE_ID,
      shiftDate: "2027-08-30",
      year: 2027,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "CONFLICT" });
  });
});
