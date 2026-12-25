import { beforeEach, describe, expect, it, vi } from "vitest";

/** ADR-132 event scope on POST /admin/shifts/operations and the publish workflow. */
const mocks = vi.hoisted(() => ({
  key: vi.fn(),
  operation: vi.fn(),
  workflow: vi.fn(),
  activeYear: vi.fn(),
  resolveScope: vi.fn(),
  findShift: vi.fn(),
  findSignup: vi.fn(),
  eventWritable: vi.fn(),
}));
// Id-keyed actions load the row's event (ADR-128/132); the archive check itself is portal-data's.
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { shifts: { findFirst: mocks.findShift }, shiftSignups: { findFirst: mocks.findSignup } } },
}));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: mocks.eventWritable }));
vi.mock("@playa-os/db", async () => ({
  ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
  validateApiKey: mocks.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: mocks.resolveScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/shifts/admin-operations", () => ({
  runShiftAdminOperation: mocks.operation,
  ShiftAdminOperationError: class extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));
vi.mock("@playa-os/portal-data/shifts/admin-workflow", () => ({ runShiftAdminWorkflow: mocks.workflow }));
const { shiftOperationsRouter } = await import("../shift-operations");
const { shiftWorkflowRouter } = await import("../shift-workflow");
const { errorHandler } = await import("../../../middleware/error-handler");
const { ShiftAdminOperationError } = await import("@playa-os/portal-data/shifts/admin-operations");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
shiftOperationsRouter.onError(errorHandler);
shiftWorkflowRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const TYPE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const EVENT_A = "22222222-2222-4222-8222-222222222222";
const EVENT_B = "33333333-3333-4333-8333-333333333333";
const eventA = { id: EVENT_A, name: "Burn 2027", slug: "burn-2027", startDate: "2027-08-29", endDate: null };
const eventB = { ...eventA, id: EVENT_B, name: "Spring 2027", slug: "spring-2027", startDate: "2027-04-10" };
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const shiftFields = { shiftTypeId: TYPE, startTime: "09:00", endTime: "11:00", maxSlots: 2 };
const createShift = { action: "create_shift", ...shiftFields, shiftDate: "2027-08-30" };
const operate = (body: unknown) =>
  shiftOperationsRouter.request("/admin/shifts/operations", { method: "POST", headers, body: JSON.stringify(body) });
const workflow = (body: unknown) =>
  shiftWorkflowRouter.request("/admin/shifts/workflow", { method: "POST", headers, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  mocks.key.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["shifts:write"] });
  mocks.operation.mockReset();
  mocks.operation.mockResolvedValue({ id: TYPE, createdCount: 1 });
  mocks.workflow.mockReset();
  mocks.workflow.mockResolvedValue({ notificationsSent: 1 });
  mocks.activeYear.mockReset();
  mocks.activeYear.mockResolvedValue({ year: 2027 });
  mocks.resolveScope.mockReset();
  mocks.resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  mocks.findShift.mockReset().mockResolvedValue(undefined);
  mocks.findSignup.mockReset().mockResolvedValue(undefined);
  mocks.eventWritable.mockReset().mockResolvedValue(undefined);
});

describe("POST /admin/shifts/operations event scope", () => {
  it("writes into an explicit event without consulting the active year", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event", event: eventA });
    expect((await operate({ ...createShift, eventId: EVENT_A })).status).toBe(200);
    expect(mocks.operation).toHaveBeenCalledWith(ORG, createShift, { year: 2027, eventId: EVENT_A });
    expect(mocks.resolveScope).toHaveBeenCalledWith({ orgId: ORG, year: undefined, eventId: EVENT_A });
    expect(mocks.activeYear).not.toHaveBeenCalled();
  });
  it("resolves a year that matches one event to that event", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event", event: eventA });
    expect((await operate({ ...createShift, year: 2027 })).status).toBe(200);
    expect(mocks.operation).toHaveBeenCalledWith(ORG, createShift, { year: 2027, eventId: EVENT_A });
  });
  it("takes the annual path for a year with no event", async () => {
    expect((await operate({ action: "clear_day", date: "2027-08-30", year: 2027 })).status).toBe(200);
    expect(mocks.operation).toHaveBeenCalledWith(ORG, { action: "clear_day", date: "2027-08-30" }, { year: 2027 });
  });
  it("answers 400 when clear_day's date is outside the scope year", async () => {
    mocks.operation.mockRejectedValue(
      new ShiftAdminOperationError("validation", "Shift date 2026-08-30 is outside year 2027"),
    );
    const response = await operate({ action: "clear_day", date: "2026-08-30", year: 2027 });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(mocks.operation).toHaveBeenCalledWith(ORG, { action: "clear_day", date: "2026-08-30" }, { year: 2027 });
  });
  it.each([
    [{ ...createShift, shiftDate: "2026-08-30" }, 2026],
    [{ action: "bulk_create", ...shiftFields, dates: ["2026-08-30", "2026-08-31"] }, 2026],
    [{ action: "clear_day", date: "2025-08-30" }, 2025],
    [{ action: "copy_day", sourceDate: "2024-08-30", targetDate: "2025-08-30" }, 2025],
  ])("derives the year from the operation's dates, never the clock (%j)", async (body, year) => {
    expect((await operate(body)).status).toBe(200);
    expect(mocks.resolveScope).toHaveBeenCalledWith({ orgId: ORG, year, eventId: undefined });
    expect(mocks.operation).toHaveBeenCalledWith(ORG, body, { year });
    expect(mocks.activeYear).not.toHaveBeenCalled();
  });
  it("rejects a bulk create spanning two years when no scope is sent", async () => {
    const response = await operate({ action: "bulk_create", ...shiftFields, dates: ["2027-12-31", "2028-01-01"] });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(mocks.resolveScope).not.toHaveBeenCalled();
    expect(mocks.operation).not.toHaveBeenCalled();
  });
  it("answers 409 EVENT_REQUIRED for an ambiguous year without writing", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [eventA, eventB] });
    const response = await operate({ action: "copy_day", sourceDate: "2027-08-29", targetDate: "2027-08-30" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "EVENT_REQUIRED",
      details: { year: 2027, candidates: [{ id: EVENT_A }, { id: EVENT_B }] },
    });
    expect(mocks.operation).not.toHaveBeenCalled();
  });
  it("answers 404 for a foreign event", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT_A });
    expect((await operate({ ...createShift, eventId: EVENT_A })).status).toBe(404);
    expect(mocks.operation).not.toHaveBeenCalled();
  });
  it("answers 400 when year and eventId disagree", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_A, year: 2026 });
    const response = await operate({ ...createShift, eventId: EVENT_A, year: 2026 });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { year: "Does not match eventId" } },
    });
    expect(mocks.operation).not.toHaveBeenCalled();
  });
  it("needs a year for an undated event, then accepts it", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, startDate: null } });
    expect((await operate({ ...createShift, eventId: EVENT_A })).status).toBe(400);
    expect(mocks.operation).not.toHaveBeenCalled();
    expect((await operate({ ...createShift, eventId: EVENT_A, year: 2027 })).status).toBe(200);
    expect(mocks.operation).toHaveBeenCalledWith(ORG, createShift, { year: 2027, eventId: EVENT_A });
  });
  it.each([
    { ...createShift, eventId: "not-a-uuid" },
    { ...createShift, year: 1999 },
    { action: "delete_shift", id: TYPE, eventId: EVENT_A },
  ])("returns the standard 400 envelope for %j", async (body) => {
    const response = await operate(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(mocks.resolveScope).not.toHaveBeenCalled();
  });
  it("authorizes before resolving any event", async () => {
    asMember();
    expect((await operate({ ...createShift, eventId: EVENT_A })).status).toBe(403);
    expect(mocks.resolveScope).not.toHaveBeenCalled();
    expect(mocks.operation).not.toHaveBeenCalled();
  });
  it("keeps two same-year events apart", async () => {
    mocks.resolveScope.mockImplementation(async ({ eventId }: { eventId?: string }) => ({
      status: "event",
      event: eventId === EVENT_B ? eventB : eventA,
    }));
    await operate({ action: "clear_day", date: "2027-08-30", eventId: EVENT_A });
    await operate({ action: "clear_day", date: "2027-08-30", eventId: EVENT_B });
    expect(mocks.operation.mock.calls.map((call) => call[2])).toEqual([
      { year: 2027, eventId: EVENT_A },
      { year: 2027, eventId: EVENT_B },
    ]);
  });
  it("leaves id-keyed actions unscoped", async () => {
    expect((await operate({ action: "delete_shift", id: TYPE })).status).toBe(200);
    expect(mocks.operation).toHaveBeenCalledWith(ORG, { action: "delete_shift", id: TYPE });
    expect(mocks.resolveScope).not.toHaveBeenCalled();
  });
  it("surfaces a date outside the scope as 400", async () => {
    mocks.operation.mockRejectedValue(new ShiftAdminOperationError("validation", "outside"));
    expect((await operate({ ...createShift, year: 2027 })).status).toBe(400);
  });
});

describe("POST /admin/shifts/workflow event scope", () => {
  it("publishes an explicit event", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event", event: eventA });
    expect((await workflow({ action: "publish", eventId: EVENT_A })).status).toBe(200);
    expect(mocks.workflow).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, {
      action: "publish",
      scope: { year: 2027, eventId: EVENT_A },
    });
    expect(mocks.activeYear).not.toHaveBeenCalled();
  });
  it("publishes the configured year when no scope is sent, never the clock", async () => {
    mocks.activeYear.mockResolvedValue({ year: 2031 });
    expect((await workflow({ action: "publish" })).status).toBe(200);
    expect(mocks.resolveScope).toHaveBeenCalledWith({ orgId: ORG, year: 2031, eventId: undefined });
    expect(mocks.workflow).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { action: "publish", scope: { year: 2031 } });
  });
  it("resolves a single-event year to that event", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event", event: eventA });
    expect((await workflow({ action: "publish", year: 2027 })).status).toBe(200);
    expect(mocks.workflow.mock.calls[0][2].scope).toEqual({ year: 2027, eventId: EVENT_A });
  });
  it("publishes the annual path for a year with no event", async () => {
    expect((await workflow({ action: "publish", year: 2026 })).status).toBe(200);
    expect(mocks.workflow.mock.calls[0][2].scope).toEqual({ year: 2026 });
  });
  it("answers 400 when no camp year is configured and no scope is sent", async () => {
    mocks.activeYear.mockResolvedValue(null);
    const response = await workflow({ action: "publish" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION" });
    expect(mocks.workflow).not.toHaveBeenCalled();
  });
  it("answers 409 EVENT_REQUIRED for an ambiguous year without notifying", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [eventA, eventB] });
    const response = await workflow({ action: "publish", year: 2027 });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(mocks.workflow).not.toHaveBeenCalled();
  });
  it("answers 404 for a foreign event and 400 for a mismatched year", async () => {
    mocks.resolveScope.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT_A });
    expect((await workflow({ action: "publish", eventId: EVENT_A })).status).toBe(404);
    mocks.resolveScope.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT_A, year: 2026 });
    expect((await workflow({ action: "publish", eventId: EVENT_A, year: 2026 })).status).toBe(400);
    expect(mocks.workflow).not.toHaveBeenCalled();
  });
  it("needs a year for an undated event", async () => {
    mocks.resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, startDate: null } });
    expect((await workflow({ action: "publish", eventId: EVENT_A })).status).toBe(400);
    expect((await workflow({ action: "publish", eventId: EVENT_A, year: 2027 })).status).toBe(200);
  });
  it("rejects a malformed scope with the standard envelope", async () => {
    const response = await workflow({ action: "publish", eventId: "nope" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { eventId: expect.any(String) } },
    });
  });
  it("authorizes before resolving any event", async () => {
    asMember();
    expect((await workflow({ action: "publish", eventId: EVENT_A })).status).toBe(403);
    expect(mocks.resolveScope).not.toHaveBeenCalled();
  });
  it("keeps two same-year events apart", async () => {
    mocks.resolveScope.mockImplementation(async ({ eventId }: { eventId?: string }) => ({
      status: "event",
      event: eventId === EVENT_B ? eventB : eventA,
    }));
    await workflow({ action: "publish", eventId: EVENT_A });
    await workflow({ action: "publish", eventId: EVENT_B });
    expect(mocks.workflow.mock.calls.map((call) => call[2].scope)).toEqual([
      { year: 2027, eventId: EVENT_A },
      { year: 2027, eventId: EVENT_B },
    ]);
  });
  it("assigns without resolving a scope and maps a non-participant to 403 NOT_PARTICIPANT", async () => {
    mocks.workflow.mockRejectedValue(new ShiftAdminOperationError("not_participant", "Not a participant"));
    const body = { action: "assign_member", shiftId: TYPE, memberId: SELF_PROFILE_ID };
    const response = await workflow(body);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "NOT_PARTICIPANT" });
    expect(mocks.workflow).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body);
    expect(mocks.resolveScope).not.toHaveBeenCalled();
  });
  it("rejects scope fields on assignment actions", async () => {
    const response = await workflow({ action: "assign_member", shiftId: TYPE, memberId: TYPE, eventId: EVENT_A });
    expect(response.status).toBe(400);
    expect(mocks.workflow).not.toHaveBeenCalled();
  });
});

describe("archived-event planner and workflow writes answer 403 EVENT_READ_ONLY (ADR-128/132)", () => {
  const SHIFT = "44444444-4444-4444-8444-444444444444";
  const SIGNUP = "55555555-5555-4555-8555-555555555555";
  const archivedA = { ...eventA, status: "archived" };
  const archivedRow = () => {
    mocks.findShift.mockResolvedValue({ eventId: EVENT_A });
    mocks.eventWritable.mockRejectedValue(new EventReadOnlyError(EVENT_A));
  };

  it.each([
    createShift,
    { action: "bulk_create", ...shiftFields, dates: ["2027-08-30"] },
    { action: "clear_day", date: "2027-08-30" },
    { action: "copy_day", sourceDate: "2027-08-29", targetDate: "2027-08-30" },
  ])("refuses a scoped action whose target event is archived (%j)", async (body) => {
    // Arrange
    mocks.resolveScope.mockResolvedValue({ status: "event", event: archivedA });

    // Act
    const response = await operate({ ...body, eventId: EVENT_A });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_A } });
    expect(mocks.operation).not.toHaveBeenCalled();
  });

  it("drops archived candidates from a write's EVENT_REQUIRED list, and refuses when all are archived", async () => {
    // Arrange
    mocks.resolveScope.mockResolvedValueOnce({
      status: "event_required",
      year: 2027,
      candidates: [archivedA, { ...eventB, status: "published" }],
    });
    mocks.resolveScope.mockResolvedValueOnce({
      status: "event_required",
      year: 2027,
      candidates: [archivedA, { ...eventB, status: "archived" }],
    });

    // Act
    const filtered = await operate({ ...createShift, year: 2027 });
    const allArchived = await operate({ ...createShift, year: 2027 });

    // Assert
    expect(filtered.status).toBe(409);
    expect((await filtered.json()).details.candidates).toEqual([expect.objectContaining({ id: EVENT_B })]);
    expect(allArchived.status).toBe(403);
    expect(await allArchived.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(mocks.operation).not.toHaveBeenCalled();
  });

  it("writes into a published event", async () => {
    // Arrange
    mocks.resolveScope.mockResolvedValue({ status: "event", event: { ...eventA, status: "published" } });

    // Act
    const response = await operate({ ...createShift, eventId: EVENT_A });

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.operation).toHaveBeenCalledWith(ORG, createShift, { year: 2027, eventId: EVENT_A });
  });

  it.each([
    { action: "update_shift", id: SHIFT, notes: "Bring gloves" },
    { action: "delete_shift", id: SHIFT },
  ])("refuses $action on a shift of an archived event", async (body) => {
    // Arrange
    archivedRow();

    // Act
    const response = await operate(body);

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_A } });
    expect(mocks.eventWritable).toHaveBeenCalledWith(expect.anything(), ORG, EVENT_A);
    expect(mocks.operation).not.toHaveBeenCalled();
  });

  it.each([
    { action: "remove_signup", id: SIGNUP },
    { action: "signup_role", id: SIGNUP, role: "lead" },
  ])("refuses $action on a signup whose shift's event is archived", async (body) => {
    // Arrange
    mocks.findSignup.mockResolvedValue({ shiftId: SHIFT });
    archivedRow();

    // Act
    const response = await operate(body);

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(mocks.findShift).toHaveBeenCalledTimes(1);
    expect(mocks.operation).not.toHaveBeenCalled();
  });

  it("runs an id-keyed action on a published event's shift", async () => {
    // Arrange
    mocks.findShift.mockResolvedValue({ eventId: EVENT_A });

    // Act
    const response = await operate({ action: "delete_shift", id: SHIFT });

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.eventWritable).toHaveBeenCalledWith(expect.anything(), ORG, EVENT_A);
    expect(mocks.operation).toHaveBeenCalledWith(ORG, { action: "delete_shift", id: SHIFT });
  });

  it("does not look up an event for org-level shift type actions", async () => {
    // Act
    const response = await operate({ action: "delete_type", id: TYPE });

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.findShift).not.toHaveBeenCalled();
    expect(mocks.findSignup).not.toHaveBeenCalled();
  });

  it("refuses publishing an archived event", async () => {
    // Arrange
    mocks.resolveScope.mockResolvedValue({ status: "event", event: archivedA });

    // Act
    const response = await workflow({ action: "publish", eventId: EVENT_A });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_A } });
    expect(mocks.workflow).not.toHaveBeenCalled();
  });

  it.each([
    { action: "assign_member", shiftId: SHIFT, memberId: SELF_PROFILE_ID },
    { action: "assign_shelter", shiftId: SHIFT, shelterId: TYPE },
  ])("refuses $action on a shift of an archived event", async (body) => {
    // Arrange
    archivedRow();

    // Act
    const response = await workflow(body);

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_A } });
    expect(mocks.workflow).not.toHaveBeenCalled();
  });

  it("assigns on a published event's shift", async () => {
    // Arrange
    mocks.findShift.mockResolvedValue({ eventId: EVENT_A });
    const body = { action: "assign_member", shiftId: SHIFT, memberId: SELF_PROFILE_ID };

    // Act
    const response = await workflow(body);

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.workflow).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, body);
  });
});
