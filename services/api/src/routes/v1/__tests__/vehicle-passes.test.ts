import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const writeYearTicketFieldsMock = vi.fn();
const listVehiclePassesMock = vi.fn();
const getVehiclePassByIdMock = vi.fn();

const listEventTicketRowsMock = vi.fn();
const writeParticipationMock = vi.fn();
const resolveEventScopeMock = vi.fn();
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (fn: (tx: unknown) => unknown) => fn({}) },
}));
vi.mock("@playa-os/portal-data/participation/write", () => ({
  writeParticipation: (...args: unknown[]) => writeParticipationMock(...args),
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: (...args: unknown[]) => resolveEventScopeMock(...args),
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));

const getActiveYearMock = vi.hoisted(() => vi.fn());
// An unscoped list resolves the configured camp year (playa-0i3qp.11.100).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => getActiveYearMock(...args),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    listEventTicketRows: listEventTicketRowsMock,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listVehiclePasses: listVehiclePassesMock,
    getVehiclePassById: getVehiclePassByIdMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/portal-data/participation/year-ticket-fields", () => ({
  writeYearTicketFields: (...args: unknown[]) => writeYearTicketFieldsMock(...args),
}));

const { vehiclePassesRouter } = await import("../vehicle-passes");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

vehiclePassesRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const PASS_ID = "33333333-3333-4333-8333-333333333333";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

function passRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PASS_ID,
    orgId: ORG,
    userId: "44444444-4444-4444-8444-444444444444",
    year: 2026,
    vehiclePassStatus: "need_pass",
    vehiclePassConfirmation: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getActiveYearMock.mockReset().mockResolvedValue({ year: 2026 });
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  writeYearTicketFieldsMock.mockReset();
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["vehicle-passes:read"],
    plan: "free",
  });
});

describe("GET /vehicle-passes", () => {
  it("reads the configured camp year's annual rows when neither year nor eventId is sent", async () => {
    listVehiclePassesMock.mockResolvedValueOnce([]);
    const res = await vehiclePassesRouter.request("/vehicle-passes", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(getActiveYearMock).toHaveBeenCalledWith(ORG);
    expect(listVehiclePassesMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ year: 2026 }));
  });

  it("lists the configured year's event when that year resolves to one, never its annual mirror", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({
      status: "event",
      event: { id: "55555555-5555-4555-8555-555555555555", status: "published", startDate: "2026-08-24" },
    });
    listEventTicketRowsMock.mockResolvedValueOnce([]);
    const res = await vehiclePassesRouter.request("/vehicle-passes", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listEventTicketRowsMock).toHaveBeenCalledWith(
      ORG,
      "55555555-5555-4555-8555-555555555555",
      expect.anything(),
    );
    expect(listVehiclePassesMock).not.toHaveBeenCalled();
  });

  it("answers 400 rather than listing every year when no camp year is configured", async () => {
    getActiveYearMock.mockResolvedValueOnce(null);
    const res = await vehiclePassesRouter.request("/vehicle-passes", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
    expect(listVehiclePassesMock).not.toHaveBeenCalled();
  });

  it("lists vehicle-pass rows scoped to the key's org", async () => {
    listVehiclePassesMock.mockResolvedValueOnce([passRow()]);
    const res = await vehiclePassesRouter.request("/vehicle-passes?vehiclePassStatus=need_pass", {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ vehiclePassStatus: string }> };
    expect(body.data[0].vehiclePassStatus).toBe("need_pass");
    expect(listVehiclePassesMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ vehiclePassStatus: "need_pass", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks vehicle-passes:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await vehiclePassesRouter.request("/vehicle-passes", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /vehicle-passes/:id", () => {
  it("returns 404 when the row isn't in the org", async () => {
    getVehiclePassByIdMock.mockResolvedValueOnce(undefined);
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

describe("member scoping (PLA-1195)", () => {
  it.each(["/vehicle-passes", `/vehicle-passes/${PASS_ID}`])(
    "GET %s returns 401 with an org key but no member token",
    async (path) => {
      const res = await vehiclePassesRouter.request(path, { headers: ORG_KEY_ONLY });
      expect(res.status).toBe(401);
      expect(listVehiclePassesMock).not.toHaveBeenCalled();
      expect(getVehiclePassByIdMock).not.toHaveBeenCalled();
    },
  );

  it("pins a non-admin member's list to their own rows", async () => {
    listVehiclePassesMock.mockResolvedValue([]);
    await vehiclePassesRouter.request("/vehicle-passes", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listVehiclePassesMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 403 when a non-admin member filters by someone else", async () => {
    const res = await vehiclePassesRouter.request(`/vehicle-passes?userId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listVehiclePassesMock).not.toHaveBeenCalled();
  });

  it("returns 404 when a non-admin member fetches someone else's row, 200 for their own", async () => {
    getVehiclePassByIdMock.mockResolvedValueOnce(passRow({ userId: OTHER_PROFILE_ID }));
    const foreign = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(foreign.status).toBe(404);

    getVehiclePassByIdMock.mockResolvedValueOnce(passRow({ userId: SELF_PROFILE_ID }));
    const own = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(own.status).toBe(200);
  });

  it("lets an admin list the whole camp (no userId filter)", async () => {
    listVehiclePassesMock.mockResolvedValue([]);
    await vehiclePassesRouter.request("/vehicle-passes", { headers: AUTH_HEADER });
    expect(listVehiclePassesMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: undefined }));
  });
});

describe("PATCH /vehicle-passes/{id} (PLA-1266)", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG,
      keyId: "k",
      scopes: ["vehicle-passes:read", "vehicle-passes:write"],
      plan: "free",
    });
    writeYearTicketFieldsMock.mockResolvedValue(undefined);
  });

  it("updates the vehicle-pass status", async () => {
    getVehiclePassByIdMock.mockResolvedValue(passRow());
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "have_pass" }),
    });
    expect(res.status).toBe(200);
    expect(writeYearTicketFieldsMock).toHaveBeenCalledWith(ORG, "44444444-4444-4444-8444-444444444444", 2026, {
      vehiclePassStatus: "have_pass",
    });
  });

  it("preserves the Waffles not-needed status and confirmation number", async () => {
    getVehiclePassByIdMock.mockResolvedValue(passRow());
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "not_needed", vehiclePassConfirmation: "VP-123" }),
    });
    expect(res.status).toBe(200);
    expect(writeYearTicketFieldsMock).toHaveBeenCalledWith(ORG, "44444444-4444-4444-8444-444444444444", 2026, {
      vehiclePassStatus: "not_needed",
      vehiclePassConfirmation: "VP-123",
    });
  });

  it("returns 404 when the row is missing", async () => {
    getVehiclePassByIdMock.mockResolvedValue(undefined);
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "have_pass" }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await vehiclePassesRouter.request(`/vehicle-passes/${PASS_ID}`, {
      method: "PATCH",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "have_pass" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("PUT member/year vehicle-passes", () => {
  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["vehicle-passes:write"], plan: "free" });
  });
  it("upserts by member and year, preserving omitted fields and accepting null", async () => {
    writeYearTicketFieldsMock.mockResolvedValue(passRow());
    const res = await vehiclePassesRouter.request(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassConfirmation: null }),
    });
    expect(res.status).toBe(200);
    expect(writeYearTicketFieldsMock).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, 2027, {
      vehiclePassConfirmation: null,
    });
  });
  it("rejects member callers before writing", async () => {
    const res = await vehiclePassesRouter.request(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`, {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassConfirmation: null }),
    });
    expect(res.status).toBe(403);
    expect(writeYearTicketFieldsMock).not.toHaveBeenCalled();
  });
  it("rejects org-key-only callers", async () => {
    const res = await vehiclePassesRouter.request(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`, {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassConfirmation: null }),
    });
    expect(res.status).toBe(401);
    expect(writeYearTicketFieldsMock).not.toHaveBeenCalled();
  });
  it("returns 404 for a member from another camp", async () => {
    const { InvalidMemberError } = await import("@playa-os/db");
    writeYearTicketFieldsMock.mockRejectedValue(new InvalidMemberError());
    const res = await vehiclePassesRouter.request(`/members/${OTHER_PROFILE_ID}/vehicle-passes/2027`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassConfirmation: null }),
    });
    expect(res.status).toBe(404);
  });
});

describe("event scope (ADR-132)", () => {
  const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const eventA = { id: EVENT_A, name: "First 2027", slug: "first-2027", startDate: "2027-06-01", endDate: null };
  const eventB = {
    id: "bbbbbbbb-0000-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Second 2027",
    slug: "second-2027",
    startDate: null,
    endDate: null,
  };
  const eventRow = {
    participationId: "55555555-5555-4555-8555-555555555555",
    orgId: ORG,
    eventId: EVENT_A,
    userId: SELF_PROFILE_ID,
    participationStatus: "confirmed",
    attendanceResponse: "attending",
    ticketStatus: "have_ticket",
    ticketConfirmationNumber: "T-1",
    ticketNotes: null,
    hasWillCallTicket: null,
    vehiclePassStatus: "need_pass",
    vehiclePassConfirmation: null,
    name: "Self",
    email: "self@example.com",
  };
  const put = (path: string) =>
    vehiclePassesRouter.request(path, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ vehiclePassStatus: "have_pass" }),
    });

  beforeEach(() => {
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG,
      keyId: "key",
      scopes: ["vehicle-passes:read", "vehicle-passes:write"],
      plan: "free",
    });
    listEventTicketRowsMock.mockResolvedValue([eventRow]);
    writeParticipationMock.mockResolvedValue({
      annualYear: null,
      event: { status: "written", eventId: EVENT_A, participationId: eventRow.participationId, created: false },
    });
  });

  it("lists one event's rows for eventId, never the annual rows", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: eventA });
    const res = await vehiclePassesRouter.request(`/vehicle-passes?eventId=${EVENT_A}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<Record<string, unknown>> };
    expect(body.data[0]).toMatchObject({
      id: eventRow.participationId,
      eventId: EVENT_A,
      year: 2027,
      vehiclePassStatus: eventRow.vehiclePassStatus,
    });
    expect(listEventTicketRowsMock).toHaveBeenCalledWith(
      ORG,
      EVENT_A,
      expect.objectContaining({ limit: expect.any(Number) }),
    );
    expect(listVehiclePassesMock).not.toHaveBeenCalled();
  });

  it("answers an ambiguous year with 409 EVENT_REQUIRED", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [eventA, eventB] });
    const res = await vehiclePassesRouter.request("/vehicle-passes?year=2027", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
  });

  it("keeps a year with no event on the annual rows", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "annual", year: 2027 });
    listVehiclePassesMock.mockResolvedValue([]);
    const res = await vehiclePassesRouter.request("/vehicle-passes?year=2027", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listVehiclePassesMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ year: 2027 }));
    expect(listEventTicketRowsMock).not.toHaveBeenCalled();
  });

  it("rejects a foreign event with 404 and a malformed eventId with 400", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_A });
    expect(
      (await vehiclePassesRouter.request(`/vehicle-passes?eventId=${EVENT_A}`, { headers: AUTH_HEADER })).status,
    ).toBe(404);
    const bad = await vehiclePassesRouter.request("/vehicle-passes?eventId=nope", { headers: AUTH_HEADER });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: "VALIDATION" });
  });

  it("writes the event participation through the shared writer and never creates one", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: eventA });
    const res = await put(`/members/${SELF_PROFILE_ID}/events/${EVENT_A}/vehicle-passes`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ eventId: EVENT_A, year: 2027 });
    expect(writeParticipationMock).toHaveBeenCalledWith(
      expect.anything(),
      { orgId: ORG, profileId: SELF_PROFILE_ID, scope: { eventId: EVENT_A } },
      { vehiclePassStatus: "have_pass" },
      { create: false },
    );
    expect(writeYearTicketFieldsMock).not.toHaveBeenCalled();
  });

  it("returns 404 PARTICIPATION_NOT_FOUND when the member is not in the event", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: eventA });
    writeParticipationMock.mockResolvedValue({
      annualYear: null,
      event: { status: "skipped", reason: "no_participation", eventId: EVENT_A },
    });
    const res = await put(`/members/${SELF_PROFILE_ID}/events/${EVENT_A}/vehicle-passes`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "PARTICIPATION_NOT_FOUND" });
  });

  it("routes a legacy year PUT to the year's single event, and 409s an ambiguous one", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: eventA });
    expect((await put(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`)).status).toBe(200);
    expect(writeParticipationMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ scope: { eventId: EVENT_A } }),
      expect.anything(),
      { create: false },
    );
    expect(writeYearTicketFieldsMock).not.toHaveBeenCalled();

    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [eventA, eventB] });
    expect((await put(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`)).status).toBe(409);
  });

  describe("archived event writes (ADR-128)", () => {
    const archived = { ...eventA, status: "archived" };

    it("refuses the event PUT on an archived event with 403 EVENT_READ_ONLY before writing", async () => {
      // Arrange
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: archived });

      // Act
      const res = await put(`/members/${SELF_PROFILE_ID}/events/${EVENT_A}/vehicle-passes`);

      // Assert
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_A } });
      expect(writeParticipationMock).not.toHaveBeenCalled();
    });

    it("refuses a legacy year PUT whose year resolves to an archived event", async () => {
      // Arrange
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: archived });

      // Act
      const res = await put(`/members/${SELF_PROFILE_ID}/vehicle-passes/2027`);

      // Assert
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_A } });
      expect(writeParticipationMock).not.toHaveBeenCalled();
      expect(writeYearTicketFieldsMock).not.toHaveBeenCalled();
    });

    it("still writes a published event's participation", async () => {
      // Arrange
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...eventA, status: "published" } });

      // Act
      const res = await put(`/members/${SELF_PROFILE_ID}/events/${EVENT_A}/vehicle-passes`);

      // Assert
      expect(res.status).toBe(200);
      expect(writeParticipationMock).toHaveBeenCalledWith(
        expect.anything(),
        { orgId: ORG, profileId: SELF_PROFILE_ID, scope: { eventId: EVENT_A } },
        { vehiclePassStatus: "have_pass" },
        { create: false },
      );
    });
  });

  describe("member visibility (ADR-128)", () => {
    const asMemberHeaders = () => ({ ...ORG_KEY_ONLY, ...asMember() });

    it("answers a member's read of a draft event as 404, without listing rows", async () => {
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...eventA, status: "draft" } });
      const res = await vehiclePassesRouter.request(`/vehicle-passes?eventId=${EVENT_A}`, {
        headers: asMemberHeaders(),
      });
      expect(res.status).toBe(404);
      expect(listEventTicketRowsMock).not.toHaveBeenCalled();
    });

    it("lets a member read their own row in an archived event", async () => {
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...eventA, status: "archived" } });
      listEventTicketRowsMock.mockResolvedValue([eventRow]);
      const res = await vehiclePassesRouter.request(`/vehicle-passes?eventId=${EVENT_A}`, {
        headers: asMemberHeaders(),
      });
      expect(res.status).toBe(200);
      expect(listEventTicketRowsMock).toHaveBeenCalledWith(
        ORG,
        EVENT_A,
        expect.objectContaining({ userId: SELF_PROFILE_ID }),
      );
    });

    it("lists only published candidates in a member's 409 EVENT_REQUIRED", async () => {
      resolveEventScopeMock.mockResolvedValue({
        status: "event_required",
        year: 2027,
        candidates: [
          { ...eventA, status: "published" },
          { ...eventB, status: "draft" },
          { ...eventB, id: "cccccccc-0000-4ccc-8ccc-cccccccccccc", status: "published" },
        ],
      });
      const res = await vehiclePassesRouter.request(`/vehicle-passes?year=2027`, { headers: asMemberHeaders() });
      expect(res.status).toBe(409);
      const body = (await res.json()) as { details?: { candidates?: { id: string }[] } };
      expect(JSON.stringify(body)).not.toContain(eventB.id);
      expect(JSON.stringify(body)).toContain(EVENT_A);
    });

    it("leaves an admin's read of a draft event unrestricted", async () => {
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...eventA, status: "draft" } });
      listEventTicketRowsMock.mockResolvedValue([eventRow]);
      const res = await vehiclePassesRouter.request(`/vehicle-passes?eventId=${EVENT_A}`, { headers: AUTH_HEADER });
      expect(res.status).toBe(200);
    });
  });

  describe("event PUT params", () => {
    it("answers a malformed eventId or year with 400 VALIDATION naming the field", async () => {
      const bad = await put(`/members/${SELF_PROFILE_ID}/events/not-a-uuid/vehicle-passes`);
      expect(bad.status).toBe(400);
      expect(await bad.json()).toMatchObject({
        code: "VALIDATION",
        details: { fields: { eventId: expect.any(String) } },
      });
      const badYear = await put(`/members/${SELF_PROFILE_ID}/events/${EVENT_A}/vehicle-passes?year=abc`);
      expect(badYear.status).toBe(400);
      expect(await badYear.json()).toMatchObject({
        code: "VALIDATION",
        details: { fields: { year: expect.any(String) } },
      });
      expect(writeParticipationMock).not.toHaveBeenCalled();
    });

    it("asks for a year for an undated event, and labels the write with the year sent", async () => {
      resolveEventScopeMock.mockResolvedValue({ status: "event", event: eventB });
      const undated = await put(`/members/${SELF_PROFILE_ID}/events/${eventB.id}/vehicle-passes`);
      expect(undated.status).toBe(400);
      expect(await undated.json()).toMatchObject({
        code: "VALIDATION",
        details: { fields: { year: expect.any(String) } },
      });
      expect(writeParticipationMock).not.toHaveBeenCalled();
      listEventTicketRowsMock.mockResolvedValue([{ ...eventRow, eventId: eventB.id }]);
      const labelled = await put(`/members/${SELF_PROFILE_ID}/events/${eventB.id}/vehicle-passes?year=2027`);
      expect(labelled.status).toBe(200);
      expect(await labelled.json()).toMatchObject({ eventId: eventB.id, year: 2027 });
      expect(resolveEventScopeMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ eventId: eventB.id, year: 2027 }),
      );
    });
  });
});
