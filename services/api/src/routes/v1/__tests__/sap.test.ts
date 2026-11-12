import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const getSapAllocationMock = vi.fn();
const updateSapAllocationMock = vi.fn();
const listSapDayAllocationsMock = vi.fn();
const upsertSapDayAllocationMock = vi.fn();
const listSapAssignmentsMock = vi.fn();
const createSapAssignmentMock = vi.fn();
const updateSapAssignmentMock = vi.fn();
const deleteSapAssignmentMock = vi.fn();
const updateSapDayAllocationMock = vi.fn();
const deleteSapDayAllocationMock = vi.fn();
const configuredYearMock = vi.fn();
const getSapRosterMock = vi.fn();
const resolveEventScopeMock = vi.fn();

vi.mock("@playa-os/portal-data/queries/sap", () => ({
  getSapAllocation: (...args: unknown[]) => getSapAllocationMock(...args),
  updateSapAllocation: (...args: unknown[]) => updateSapAllocationMock(...args),
  listSapDayAllocations: (...args: unknown[]) => listSapDayAllocationsMock(...args),
  upsertSapDayAllocation: (...args: unknown[]) => upsertSapDayAllocationMock(...args),
  listSapAssignments: (...args: unknown[]) => listSapAssignmentsMock(...args),
  createSapAssignment: (...args: unknown[]) => createSapAssignmentMock(...args),
  updateSapAssignment: (...args: unknown[]) => updateSapAssignmentMock(...args),
  deleteSapAssignment: (...args: unknown[]) => deleteSapAssignmentMock(...args),
  updateSapDayAllocation: (...args: unknown[]) => updateSapDayAllocationMock(...args),
  deleteSapDayAllocation: (...args: unknown[]) => deleteSapDayAllocationMock(...args),
  getSapRoster: (...args: unknown[]) => getSapRosterMock(...args),
}));

// The configured camp year (null: none configured), read through services/api's configuredCampYear.
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: async (orgId: string) => {
    const year = await configuredYearMock(orgId);
    return year === null ? null : { year };
  },
}));

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { sapRouter } = await import("../sap");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, asAdmin } = await import("./member-token-helpers");

sapRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const ASSIGNMENT_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const USER_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const DAY_ID = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const EVENT = "abababab-abab-4bab-8bab-abababababab";
const event = { id: EVENT, name: "Burn 2027", slug: "burn-2027", startDate: "2027-08-29", endDate: null };

function adminAuthed() {
  return { ...ORG_KEY_ONLY, ...asAdmin() };
}

function memberAuthed() {
  return { ...ORG_KEY_ONLY, ...asMember() };
}

const { ConflictError: PortalConflictError } = await import("@playa-os/portal-infra/errors");

beforeEach(() => {
  vi.clearAllMocks();
  configuredYearMock.mockReset();
  configuredYearMock.mockResolvedValue(2026);
  resolveEventScopeMock.mockReset();
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["sap:read", "sap:write"],
    plan: "free",
  });
});

describe("GET /sap/allocation", () => {
  it("returns the active-year allocation summary for an admin", async () => {
    getSapAllocationMock.mockResolvedValue({
      year: 2026,
      eventId: null,
      totalAllocated: 40,
      notes: null,
      totalAssigned: 5,
    });
    const res = await sapRouter.request("/sap/allocation", { headers: adminAuthed() });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ year: 2026, eventId: null, totalAllocated: 40, notes: null, totalAssigned: 5 });
    expect(configuredYearMock).toHaveBeenCalledWith(ORG);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG, year: 2026, eventId: undefined });
    expect(getSapAllocationMock).toHaveBeenCalledWith(ORG, { year: 2026 });
  });

  it("403s for a non-admin member", async () => {
    const res = await sapRouter.request("/sap/allocation", { headers: memberAuthed() });
    expect(res.status).toBe(403);
    expect(getSapAllocationMock).not.toHaveBeenCalled();
  });

  it("401s on an org key alone", async () => {
    const res = await sapRouter.request("/sap/allocation", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(getSapAllocationMock).not.toHaveBeenCalled();
  });

  it("409s when there is no active camp year", async () => {
    configuredYearMock.mockResolvedValue(null);
    const res = await sapRouter.request("/sap/allocation", { headers: adminAuthed() });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "No active camp year — set one in Bookkeeping first" });
    expect(getSapAllocationMock).not.toHaveBeenCalled();
  });
});

describe("PUT /sap/allocation", () => {
  it("updates the allocation for an admin", async () => {
    // The route now returns updateSapAllocation's own result directly instead of
    // re-fetching via getSapAllocation, so a year change between write and read
    // can't turn a successful update into a misleading 409.
    updateSapAllocationMock.mockResolvedValue({
      year: 2026,
      eventId: null,
      totalAllocated: 50,
      notes: "bump",
      totalAssigned: 5,
    });
    const res = await sapRouter.request("/sap/allocation", {
      method: "PUT",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ totalAllocated: 50, notes: "bump" }),
    });
    expect(res.status).toBe(200);
    expect(updateSapAllocationMock).toHaveBeenCalledWith(ORG, { totalAllocated: 50, notes: "bump", year: 2026 });
    expect(await res.json()).toEqual({
      year: 2026,
      eventId: null,
      totalAllocated: 50,
      notes: "bump",
      totalAssigned: 5,
    });
    expect(getSapAllocationMock).not.toHaveBeenCalled();
  });

  it("403s for a non-admin member", async () => {
    const res = await sapRouter.request("/sap/allocation", {
      method: "PUT",
      headers: { ...memberAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ totalAllocated: 50 }),
    });
    expect(res.status).toBe(403);
    expect(updateSapAllocationMock).not.toHaveBeenCalled();
  });
});

describe("GET /sap/day-allocations", () => {
  it("lists day allocations for an admin", async () => {
    listSapDayAllocationsMock.mockResolvedValue([
      { id: DAY_ID, year: 2026, eventId: null, accessDate: "2026-08-20", slotsAvailable: 10, notes: null },
    ]);
    const res = await sapRouter.request("/sap/day-allocations", { headers: adminAuthed() });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [{ id: DAY_ID, year: 2026, eventId: null, accessDate: "2026-08-20", slotsAvailable: 10, notes: null }],
    });
    expect(listSapDayAllocationsMock).toHaveBeenCalledWith(ORG, { year: 2026 });
  });

  it("403s for a non-admin member", async () => {
    const res = await sapRouter.request("/sap/day-allocations", { headers: memberAuthed() });
    expect(res.status).toBe(403);
    expect(listSapDayAllocationsMock).not.toHaveBeenCalled();
  });
});

describe("PUT /sap/day-allocations", () => {
  it("upserts a day allocation for an admin", async () => {
    upsertSapDayAllocationMock.mockResolvedValue({
      id: DAY_ID,
      year: 2026,
      accessDate: "2026-08-20",
      slotsAvailable: 10,
      notes: null,
    });
    const res = await sapRouter.request("/sap/day-allocations", {
      method: "PUT",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ accessDate: "2026-08-20", slotsAvailable: 10 }),
    });
    expect(res.status).toBe(200);
    expect(upsertSapDayAllocationMock).toHaveBeenCalledWith(ORG, {
      accessDate: "2026-08-20",
      slotsAvailable: 10,
      year: 2026,
    });
  });

  it("400s on a malformed date", async () => {
    const res = await sapRouter.request("/sap/day-allocations", {
      method: "PUT",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ accessDate: "not-a-date", slotsAvailable: 10 }),
    });
    expect(res.status).toBe(400);
    expect(upsertSapDayAllocationMock).not.toHaveBeenCalled();
  });

  // sap_day_allocations has a global UNIQUE(year, access_date) with no org_id —
  // the query layer fails closed rather than let a naive upsert collide across orgs.
  it("409s on a cross-org day collision", async () => {
    upsertSapDayAllocationMock.mockRejectedValue(
      new PortalConflictError("Day allocation for this date is held by another org"),
    );
    const res = await sapRouter.request("/sap/day-allocations", {
      method: "PUT",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ accessDate: "2026-08-20", slotsAvailable: 10 }),
    });
    expect(res.status).toBe(409);
  });

  it("403s for a non-admin member", async () => {
    const res = await sapRouter.request("/sap/day-allocations", {
      method: "PUT",
      headers: { ...memberAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ accessDate: "2026-08-20", slotsAvailable: 10 }),
    });
    expect(res.status).toBe(403);
    expect(upsertSapDayAllocationMock).not.toHaveBeenCalled();
  });
});

describe("GET /sap/assignments", () => {
  it("lists assignments for an admin", async () => {
    listSapAssignmentsMock.mockResolvedValue([
      {
        id: ASSIGNMENT_ID,
        userId: USER_ID,
        year: 2026,
        sapNumber: "SAP-1",
        vehicleDescription: null,
        licensePlate: null,
        arrivalDate: null,
        notes: null,
      },
    ]);
    const res = await sapRouter.request("/sap/assignments", { headers: adminAuthed() });
    expect(res.status).toBe(200);
    expect((await res.json()).items[0].id).toBe(ASSIGNMENT_ID);
    expect(listSapAssignmentsMock).toHaveBeenCalledWith(ORG, { year: 2026 });
  });

  it("403s for a non-admin member", async () => {
    const res = await sapRouter.request("/sap/assignments", { headers: memberAuthed() });
    expect(res.status).toBe(403);
    expect(listSapAssignmentsMock).not.toHaveBeenCalled();
  });
});

describe("POST /sap/assignments", () => {
  it("creates an assignment for an admin", async () => {
    createSapAssignmentMock.mockResolvedValue({
      id: ASSIGNMENT_ID,
      userId: USER_ID,
      year: 2026,
      sapNumber: null,
      vehicleDescription: null,
      licensePlate: null,
      arrivalDate: null,
      notes: null,
    });
    const res = await sapRouter.request("/sap/assignments", {
      method: "POST",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: USER_ID }),
    });
    expect(res.status).toBe(201);
    expect(createSapAssignmentMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: USER_ID }));
  });

  it("404s when userId is not a member of this org", async () => {
    createSapAssignmentMock.mockRejectedValue(
      new (await import("@playa-os/portal-infra/errors")).NotFoundError("Member"),
    );
    const res = await sapRouter.request("/sap/assignments", {
      method: "POST",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: USER_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("403s for a non-admin member", async () => {
    const res = await sapRouter.request("/sap/assignments", {
      method: "POST",
      headers: { ...memberAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: USER_ID }),
    });
    expect(res.status).toBe(403);
    expect(createSapAssignmentMock).not.toHaveBeenCalled();
  });
});

describe("PATCH /sap/assignments", () => {
  it("updates an assignment for an admin", async () => {
    updateSapAssignmentMock.mockResolvedValue({
      id: ASSIGNMENT_ID,
      userId: USER_ID,
      year: 2026,
      sapNumber: "SAP-2",
      vehicleDescription: null,
      licensePlate: null,
      arrivalDate: null,
      notes: null,
    });
    const res = await sapRouter.request("/sap/assignments", {
      method: "PATCH",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId: ASSIGNMENT_ID, sapNumber: "SAP-2" }),
    });
    expect(res.status).toBe(200);
    expect(updateSapAssignmentMock).toHaveBeenCalledWith(
      ORG,
      ASSIGNMENT_ID,
      expect.objectContaining({ sapNumber: "SAP-2" }),
    );
  });

  it("404s for an unknown assignment", async () => {
    updateSapAssignmentMock.mockRejectedValue(
      new (await import("@playa-os/portal-infra/errors")).NotFoundError("Assignment", ASSIGNMENT_ID),
    );
    const res = await sapRouter.request("/sap/assignments", {
      method: "PATCH",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId: ASSIGNMENT_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("403s for a non-admin member", async () => {
    const res = await sapRouter.request("/sap/assignments", {
      method: "PATCH",
      headers: { ...memberAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId: ASSIGNMENT_ID }),
    });
    expect(res.status).toBe(403);
    expect(updateSapAssignmentMock).not.toHaveBeenCalled();
  });
});

describe("DELETE /sap/assignments", () => {
  it("deletes an assignment for an admin", async () => {
    deleteSapAssignmentMock.mockResolvedValue(undefined);
    const res = await sapRouter.request("/sap/assignments", {
      method: "DELETE",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId: ASSIGNMENT_ID }),
    });
    expect(res.status).toBe(200);
    expect(deleteSapAssignmentMock).toHaveBeenCalledWith(ORG, ASSIGNMENT_ID, {});
  });

  it("404s for an unknown assignment", async () => {
    deleteSapAssignmentMock.mockRejectedValue(
      new (await import("@playa-os/portal-infra/errors")).NotFoundError("Assignment", ASSIGNMENT_ID),
    );
    const res = await sapRouter.request("/sap/assignments", {
      method: "DELETE",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId: ASSIGNMENT_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("403s for a non-admin member", async () => {
    const res = await sapRouter.request("/sap/assignments", {
      method: "DELETE",
      headers: { ...memberAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId: ASSIGNMENT_ID }),
    });
    expect(res.status).toBe(403);
    expect(deleteSapAssignmentMock).not.toHaveBeenCalled();
  });
});

describe("SAP cutover year and day identity", () => {
  it("passes an explicit planning year through instead of the clock", async () => {
    getSapAllocationMock.mockResolvedValue({
      year: 2027,
      eventId: null,
      totalAllocated: 0,
      totalAssigned: 0,
      notes: null,
    });
    const response = await sapRouter.request("/sap/allocation?year=2027", { headers: adminAuthed() });
    expect(response.status).toBe(200);
    expect(configuredYearMock).not.toHaveBeenCalled();
    expect(getSapAllocationMock).toHaveBeenCalledWith(ORG, { year: 2027 });
  });
  it("updates a tenant-scoped day id only for admins", async () => {
    const body = JSON.stringify({ slotsAvailable: 5, notes: "Planning" });
    const denied = await sapRouter.request(`/sap/day-allocations/${DAY_ID}`, {
      method: "PATCH",
      headers: { ...memberAuthed(), "Content-Type": "application/json" },
      body,
    });
    expect(denied.status).toBe(403);
    expect(updateSapDayAllocationMock).not.toHaveBeenCalled();
    const response = await sapRouter.request(`/sap/day-allocations/${DAY_ID}`, {
      method: "PATCH",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body,
    });
    expect(response.status).toBe(200);
    expect(updateSapDayAllocationMock).toHaveBeenCalledWith(ORG, DAY_ID, { slotsAvailable: 5, notes: "Planning" });
  });
  it("deletes by scoped id and never accepts an org id from the request", async () => {
    const response = await sapRouter.request(`/sap/day-allocations/${DAY_ID}`, {
      method: "DELETE",
      headers: adminAuthed(),
    });
    expect(response.status).toBe(200);
    expect(deleteSapDayAllocationMock).toHaveBeenCalledWith(ORG, DAY_ID, {});
  });
});

describe("SAP event scope (ADR-132)", () => {
  const eventAllocation = { year: 2027, eventId: EVENT, totalAllocated: 12, notes: null, totalAssigned: 3 };

  it("reads an explicit event's allocation with the event year as its label", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    getSapAllocationMock.mockResolvedValue(eventAllocation);
    const res = await sapRouter.request(`/sap/allocation?eventId=${EVENT}`, { headers: adminAuthed() });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(eventAllocation);
    expect(configuredYearMock).not.toHaveBeenCalled();
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG, year: undefined, eventId: EVENT });
    expect(getSapAllocationMock).toHaveBeenCalledWith(ORG, { year: 2027, eventId: EVENT });
  });

  it("resolves an unambiguous year to its single event", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    listSapAssignmentsMock.mockResolvedValue([]);
    const res = await sapRouter.request("/sap/assignments?year=2027", { headers: adminAuthed() });
    expect(res.status).toBe(200);
    expect(listSapAssignmentsMock).toHaveBeenCalledWith(ORG, { year: 2027, eventId: EVENT });
  });

  it("returns 409 EVENT_REQUIRED with candidates when a year matches several events", async () => {
    const second = { ...event, id: "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd", slug: "regional-2027" };
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event, second] });
    const res = await sapRouter.request("/sap/day-allocations?year=2027", { headers: adminAuthed() });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.candidates).toHaveLength(2);
    expect(listSapDayAllocationsMock).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization, before any write", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT });
    const res = await sapRouter.request("/sap/assignments", {
      method: "POST",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: USER_ID, eventId: EVENT }),
    });
    expect(res.status).toBe(404);
    expect(createSapAssignmentMock).not.toHaveBeenCalled();
  });

  it("returns 400 when year and eventId disagree", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "year_mismatch", eventId: EVENT, year: 2026, eventYear: 2027 });
    const res = await sapRouter.request(`/sap/allocation?eventId=${EVENT}&year=2026`, { headers: adminAuthed() });
    expect(res.status).toBe(400);
    expect(getSapAllocationMock).not.toHaveBeenCalled();
  });

  it("writes an event-scoped assignment and passes the event to id-keyed deletes", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    createSapAssignmentMock.mockResolvedValue({
      id: ASSIGNMENT_ID,
      userId: USER_ID,
      year: 2027,
      eventId: EVENT,
      sapNumber: null,
      vehicleDescription: null,
      licensePlate: null,
      arrivalDate: null,
      notes: null,
    });
    const created = await sapRouter.request("/sap/assignments", {
      method: "POST",
      headers: { ...adminAuthed(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId: USER_ID, eventId: EVENT }),
    });
    expect(created.status).toBe(201);
    expect(createSapAssignmentMock).toHaveBeenCalledWith(ORG, { userId: USER_ID, year: 2027, eventId: EVENT });

    const removed = await sapRouter.request(`/sap/day-allocations/${DAY_ID}?eventId=${EVENT}`, {
      method: "DELETE",
      headers: adminAuthed(),
    });
    expect(removed.status).toBe(200);
    expect(deleteSapDayAllocationMock).toHaveBeenCalledWith(ORG, DAY_ID, { eventId: EVENT });
  });

  it("reads the event roster for an event scope", async () => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["sap:read", "members:read"],
      plan: "free",
    });
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    getSapRosterMock.mockResolvedValue([]);
    const res = await sapRouter.request(`/sap/roster?eventId=${EVENT}`, { headers: adminAuthed() });
    expect(res.status).toBe(200);
    expect(getSapRosterMock).toHaveBeenCalledWith(ORG, { year: 2027, eventId: EVENT });
  });
});

describe("SAP archived events (ADR-128/132)", () => {
  const archived = { ...event, status: "archived" };
  const published = { ...event, status: "published" };
  const json = { "Content-Type": "application/json" };
  const assignmentRow = {
    id: ASSIGNMENT_ID,
    userId: USER_ID,
    year: 2027,
    eventId: EVENT,
    sapNumber: null,
    vehicleDescription: null,
    licensePlate: null,
    arrivalDate: null,
    notes: null,
  };

  // Every SAP write that can target an event, with its domain writer and a success value.
  const writes = [
    {
      name: "PUT /sap/allocation",
      path: "/sap/allocation",
      init: { method: "PUT", body: JSON.stringify({ eventId: EVENT, totalAllocated: 5 }) },
      writer: updateSapAllocationMock,
      result: { year: 2027, eventId: EVENT, totalAllocated: 5, notes: null, totalAssigned: 0 },
    },
    {
      name: "PUT /sap/day-allocations",
      path: "/sap/day-allocations",
      init: { method: "PUT", body: JSON.stringify({ eventId: EVENT, accessDate: "2027-08-20", slotsAvailable: 4 }) },
      writer: upsertSapDayAllocationMock,
      result: { id: DAY_ID, year: 2027, eventId: EVENT, accessDate: "2027-08-20", slotsAvailable: 4, notes: null },
    },
    {
      name: "POST /sap/assignments",
      path: "/sap/assignments",
      init: { method: "POST", body: JSON.stringify({ eventId: EVENT, userId: USER_ID }) },
      writer: createSapAssignmentMock,
      result: assignmentRow,
    },
    {
      name: "PATCH /sap/assignments",
      path: "/sap/assignments",
      init: {
        method: "PATCH",
        body: JSON.stringify({ eventId: EVENT, assignmentId: ASSIGNMENT_ID, sapNumber: "S-1" }),
      },
      writer: updateSapAssignmentMock,
      result: assignmentRow,
    },
    {
      name: "DELETE /sap/assignments",
      path: "/sap/assignments",
      init: { method: "DELETE", body: JSON.stringify({ eventId: EVENT, assignmentId: ASSIGNMENT_ID }) },
      writer: deleteSapAssignmentMock,
      result: undefined,
    },
    {
      name: "PATCH /sap/day-allocations/{id}",
      path: `/sap/day-allocations/${DAY_ID}`,
      init: { method: "PATCH", body: JSON.stringify({ eventId: EVENT, slotsAvailable: 4 }) },
      writer: updateSapDayAllocationMock,
      result: undefined,
    },
    {
      name: "DELETE /sap/day-allocations/{id}",
      path: `/sap/day-allocations/${DAY_ID}?eventId=${EVENT}`,
      init: { method: "DELETE" },
      writer: deleteSapDayAllocationMock,
      result: undefined,
    },
  ];

  it.each(writes)("$name returns 403 EVENT_READ_ONLY for an archived event, before any write", async (write) => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: archived });

    // Act
    const res = await sapRouter.request(write.path, { ...write.init, headers: { ...adminAuthed(), ...json } });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT } });
    expect(write.writer).not.toHaveBeenCalled();
  });

  it.each(writes)("$name still writes a published event", async (write) => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: published });
    write.writer.mockResolvedValue(write.result);

    // Act
    const res = await sapRouter.request(write.path, { ...write.init, headers: { ...adminAuthed(), ...json } });

    // Assert
    expect(res.status).toBeLessThan(300);
    const [orgId, ...rest] = write.writer.mock.calls[0] ?? [];
    expect(orgId).toBe(ORG);
    expect(rest).toContainEqual(expect.objectContaining({ eventId: EVENT }));
  });

  it("refuses a year-only write whose every candidate event is archived", async () => {
    // Arrange
    const second = { ...archived, id: "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd", slug: "regional-2027" };
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [archived, second] });

    // Act
    const res = await sapRouter.request("/sap/allocation", {
      method: "PUT",
      headers: { ...adminAuthed(), ...json },
      body: JSON.stringify({ year: 2027, totalAllocated: 5 }),
    });

    // Assert
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("EVENT_READ_ONLY");
    expect(updateSapAllocationMock).not.toHaveBeenCalled();
  });

  it("still reads an archived event's allocation", async () => {
    // Arrange
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: archived });
    getSapAllocationMock.mockResolvedValue({
      year: 2027,
      eventId: EVENT,
      totalAllocated: 5,
      notes: null,
      totalAssigned: 1,
    });

    // Act
    const res = await sapRouter.request(`/sap/allocation?eventId=${EVENT}`, { headers: adminAuthed() });

    // Assert
    expect(res.status).toBe(200);
    expect(getSapAllocationMock).toHaveBeenCalledWith(ORG, { year: 2027, eventId: EVENT });
  });

  it("leaves an unscoped id-keyed write on the annual path without resolving an event", async () => {
    // Arrange
    deleteSapAssignmentMock.mockResolvedValue(undefined);

    // Act
    const res = await sapRouter.request("/sap/assignments", {
      method: "DELETE",
      headers: { ...adminAuthed(), ...json },
      body: JSON.stringify({ assignmentId: ASSIGNMENT_ID }),
    });

    // Assert
    expect(res.status).toBe(200);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(deleteSapAssignmentMock).toHaveBeenCalledWith(ORG, ASSIGNMENT_ID, {});
  });
});
