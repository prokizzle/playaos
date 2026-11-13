import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listMeetingsMock = vi.fn();
const getMeetingByIdMock = vi.fn();
const resolveEventScopeMock = vi.fn();
const getActiveYearMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listMeetings: listMeetingsMock,
    getMeetingById: getMeetingByIdMock,
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

const setMeetingRsvpMock = vi.fn();
const cancelMeetingRsvpMock = vi.fn();
const createMeetingMock = vi.fn();
const sendMeetingInvitationsMock = vi.fn();
const deactivateMeetingMock = vi.fn();
const { MeetingRsvpNotParticipantErrorMock } = vi.hoisted(() => ({
  MeetingRsvpNotParticipantErrorMock: class extends Error {},
}));
vi.mock("@playa-os/portal-data/meetings", () => ({
  sendMeetingInvitations: (...args: unknown[]) => sendMeetingInvitationsMock(...args),
}));
vi.mock("@playa-os/portal-data/meetings/rsvp", () => ({
  MeetingRsvpNotParticipantError: MeetingRsvpNotParticipantErrorMock,
  setMeetingRsvp: (...args: unknown[]) => setMeetingRsvpMock(...args),
  cancelMeetingRsvp: (...args: unknown[]) => cancelMeetingRsvpMock(...args),
}));
vi.mock("@playa-os/portal-data/meetings/write", () => ({
  createMeeting: (...args: unknown[]) => createMeetingMock(...args),
  deactivateMeeting: (...args: unknown[]) => deactivateMeetingMock(...args),
}));

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
// Unscoped creates read the configured active camp year, never the clock (ADR-132).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: getActiveYearMock }));

const { meetingsRouter } = await import("../meetings");
const { errorHandler } = await import("../../../middleware/error-handler");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");

meetingsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const MEETING_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

function meetingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: MEETING_ID,
    orgId: ORG,
    year: 2026,
    title: "Kickoff",
    description: null,
    isMandatory: false,
    targetGroup: "all_members",
    isActive: true,
    createdAt: "2026-05-01T00:00:00.000Z",
    meetingDateOptions: [
      {
        id: "opt-1",
        startsAt: "2026-06-01T18:00:00.000Z",
        endsAt: null,
        location: "Zoom",
        meetingRsvps: [{ id: "rsvp-1", userId: "u1", profile: { id: "u1", name: "Ada" } }],
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  getActiveYearMock.mockResolvedValue({ year: 2026 });
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["meetings:read", "meetings:write"],
    plan: "free",
  });
});

describe("GET /meetings", () => {
  it("lists meetings with date options", async () => {
    listMeetingsMock.mockResolvedValueOnce([meetingRow()]);
    const res = await meetingsRouter.request("/meetings?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<{
        createdAt: string | null;
        dateOptions: Array<{ location: string; rsvps: Array<{ user: { name: string } | null }> }>;
      }>;
    };
    expect(body.data[0].createdAt).toBe("2026-05-01T00:00:00.000Z");
    expect(body.data[0].dateOptions[0].location).toBe("Zoom");
    expect(body.data[0].dateOptions[0].rsvps[0].user).toEqual({ id: "u1", name: "Ada" });
    expect(listMeetingsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ scope: { kind: "annual", year: 2026 }, limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks meetings:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await meetingsRouter.request("/meetings", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /meetings/:id", () => {
  it("returns a meeting with date options", async () => {
    getMeetingByIdMock.mockResolvedValueOnce(meetingRow());
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; orgId: string; dateOptions: Array<{ location: string }> };
    expect(body.id).toBe(MEETING_ID);
    expect(body.orgId).toBe(ORG);
    expect(body.dateOptions[0].location).toBe("Zoom");
    expect(getMeetingByIdMock).toHaveBeenCalledWith(MEETING_ID, ORG, { hideDraftEvents: true });
  });

  // playa-0i3qp.11.138: a draft event's meeting is the unknown id's 404 for everyone but an active admin.
  it("hides draft-event meetings from a member, and shows them to an active admin", async () => {
    getMeetingByIdMock.mockResolvedValue(meetingRow());
    await meetingsRouter.request(`/meetings/${MEETING_ID}`, { headers: { ...AUTH_HEADER, ...asMember() } });
    expect(getMeetingByIdMock).toHaveBeenLastCalledWith(MEETING_ID, ORG, { hideDraftEvents: true });
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}`, { headers: { ...AUTH_HEADER, ...asAdmin() } });
    expect(res.status).toBe(200);
    expect(getMeetingByIdMock).toHaveBeenLastCalledWith(MEETING_ID, ORG, { hideDraftEvents: false });
  });

  it("returns 404 when the meeting isn't in the org", async () => {
    getMeetingByIdMock.mockResolvedValueOnce(undefined);
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});

const { asAdmin, asMember } = await import("./member-token-helpers");

describe("POST /meetings (PLA-1266)", () => {
  const body = {
    title: "Kickoff",
    isMandatory: false,
    targetGroup: "all_members",
    dateOptions: [{ startsAt: "2026-06-01T18:00:00.000Z", location: "Zoom" }],
  };

  it("creates a meeting and returns it", async () => {
    createMeetingMock.mockResolvedValue({ ok: true, value: { id: MEETING_ID } });
    getMeetingByIdMock.mockResolvedValue(meetingRow());
    const res = await meetingsRouter.request("/meetings", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    expect(sendMeetingInvitationsMock).not.toHaveBeenCalled();
    expect(createMeetingMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG, data: expect.objectContaining({ title: "Kickoff" }) }),
    );
  });

  it("notifies only when requested, after creation, using the committed year", async () => {
    createMeetingMock.mockResolvedValue({ ok: true, value: { id: MEETING_ID } });
    getMeetingByIdMock.mockResolvedValue(meetingRow({ year: 2032 }));
    sendMeetingInvitationsMock.mockResolvedValue(undefined);
    const res = await meetingsRouter.request("/meetings", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, notifyMembers: true }),
    });
    expect(res.status).toBe(201);
    expect(sendMeetingInvitationsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ id: MEETING_ID, year: 2032 }),
    );
    expect(createMeetingMock.mock.invocationCallOrder[0]).toBeLessThan(
      sendMeetingInvitationsMock.mock.invocationCallOrder[0],
    );
  });

  it("returns 403 for a non-admin member", async () => {
    const res = await meetingsRouter.request("/meetings", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(403);
    expect(createMeetingMock).not.toHaveBeenCalled();
  });

  it("returns 409 when there is no active camp year", async () => {
    getActiveYearMock.mockResolvedValueOnce(null);
    const res = await meetingsRouter.request("/meetings", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(409);
    expect(createMeetingMock).not.toHaveBeenCalled();
  });
});

describe("meetings with an event scope (ADR-132)", () => {
  const EVENT = "55555555-5555-4555-8555-555555555555";
  const event = { id: EVENT, name: "Regional", slug: "regional", startDate: "2027-03-01", endDate: null };
  const body = { title: "Prep", isMandatory: false, targetGroup: "all_members", dateOptions: [] };
  const post = (payload: Record<string, unknown>) =>
    meetingsRouter.request("/meetings", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

  it("lists every active meeting when neither eventId nor year is sent", async () => {
    listMeetingsMock.mockResolvedValueOnce([]);
    await meetingsRouter.request("/meetings", { headers: AUTH_HEADER });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(listMeetingsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ scope: undefined }));
  });

  it("lists an explicit event's meetings by the shared provenance rule and labels them (playa-0i3qp.11.22)", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listMeetingsMock.mockResolvedValueOnce([meetingRow({ eventId: EVENT })]);
    const res = await meetingsRouter.request(`/meetings?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    // No year rides along: legacy rows come only from the event's provenance, never "the same year".
    expect(listMeetingsMock.mock.calls[0][1]).toEqual({
      scope: { kind: "event", eventId: EVENT },
      limit: 51,
      offset: 0,
    });
    expect(((await res.json()) as { data: Array<{ eventId: string }> }).data[0].eventId).toBe(EVENT);
  });

  it("reads same-year events A and B each by their own id, never the shared year", async () => {
    const OTHER = "66666666-6666-4666-8666-666666666666";
    resolveEventScopeMock
      .mockResolvedValueOnce({ status: "event", event })
      .mockResolvedValueOnce({ status: "event", event: { ...event, id: OTHER, slug: "main" } });
    listMeetingsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await meetingsRouter.request(`/meetings?eventId=${EVENT}`, { headers: AUTH_HEADER });
    // A year that resolves to one event takes the event rule too.
    await meetingsRouter.request("/meetings?year=2027", { headers: AUTH_HEADER });
    expect(listMeetingsMock.mock.calls.map((call) => call[1].scope)).toEqual([
      { kind: "event", eventId: EVENT },
      { kind: "event", eventId: OTHER },
    ]);
  });

  it("keeps a year with no event on the annual read", async () => {
    listMeetingsMock.mockResolvedValueOnce([meetingRow()]);
    const res = await meetingsRouter.request("/meetings?year=2026", { headers: AUTH_HEADER });
    expect(((await res.json()) as { data: Array<{ eventId: null }> }).data[0].eventId).toBeNull();
    expect(listMeetingsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ scope: { kind: "annual", year: 2026 } }),
    );
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year on read and create", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event] });
    const list = await meetingsRouter.request("/meetings?year=2027", { headers: AUTH_HEADER });
    expect(list.status).toBe(409);
    expect(((await list.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    const created = await post({ ...body, year: 2027 });
    expect(created.status).toBe(409);
    expect(listMeetingsMock).not.toHaveBeenCalled();
    expect(createMeetingMock).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT });
    expect((await meetingsRouter.request(`/meetings?eventId=${EVENT}`, { headers: AUTH_HEADER })).status).toBe(404);
    expect((await post({ ...body, eventId: EVENT })).status).toBe(404);
    expect(createMeetingMock).not.toHaveBeenCalled();
  });

  it("creates an event meeting and invites that event's participants", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    createMeetingMock.mockResolvedValue({ ok: true, value: { id: MEETING_ID } });
    getMeetingByIdMock.mockResolvedValue(meetingRow({ year: 2027, eventId: EVENT }));
    const res = await post({ ...body, eventId: EVENT, notifyMembers: true });
    expect(res.status).toBe(201);
    expect(getActiveYearMock).not.toHaveBeenCalled();
    expect(createMeetingMock).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: { year: 2027, eventId: EVENT },
        data: expect.not.objectContaining({ eventId: EVENT }),
      }),
    );
    expect(sendMeetingInvitationsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: EVENT }));
  });

  it("resolves the active camp year through the event rule when unscoped", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: { ...event, startDate: "2026-08-30" } });
    createMeetingMock.mockResolvedValue({ ok: true, value: { id: MEETING_ID } });
    getMeetingByIdMock.mockResolvedValue(meetingRow({ eventId: EVENT }));
    await post(body);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG, year: 2026, eventId: undefined });
    expect(createMeetingMock).toHaveBeenCalledWith(expect.objectContaining({ scope: { year: 2026, eventId: EVENT } }));
  });
});

describe("DELETE /meetings/:id (PLA-1266)", () => {
  it("archives a meeting", async () => {
    deactivateMeetingMock.mockResolvedValue({ ok: true, value: { id: MEETING_ID } });
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}`, {
      method: "DELETE",
      headers: { ...AUTH_HEADER, ...asAdmin() },
    });
    expect(res.status).toBe(200);
  });

  it("returns 404 for a missing meeting", async () => {
    deactivateMeetingMock.mockResolvedValue({ ok: false, code: "not_found", error: "Meeting not found" });
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}`, {
      method: "DELETE",
      headers: { ...AUTH_HEADER, ...asAdmin() },
    });
    expect(res.status).toBe(404);
  });
});

describe("member meeting responses", () => {
  const dateOptionId = "44444444-4444-4444-8444-444444444444";
  it("requires a member token for both writes", async () => {
    for (const method of ["PUT", "DELETE"]) {
      const res = await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
        method,
        headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
        ...(method === "PUT" ? { body: JSON.stringify({ dateOptionId }) } : {}),
      });
      expect(res.status).toBe(401);
    }
    expect(setMeetingRsvpMock).not.toHaveBeenCalled();
    expect(cancelMeetingRsvpMock).not.toHaveBeenCalled();
  });

  it("pins RSVP identity to the authenticated member", async () => {
    setMeetingRsvpMock.mockResolvedValue(true);
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ dateOptionId, profileId: "attacker-controlled" }),
    });
    expect(res.status).toBe(200);
    expect(setMeetingRsvpMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: ORG,
        meetingId: MEETING_ID,
        dateOptionId,
        hideDrafts: true,
      }),
    );
    expect(setMeetingRsvpMock.mock.calls[0][0].profileId).not.toBe("attacker-controlled");
  });

  it("lets an active admin's RSVP see a draft event's meeting (playa-0i3qp.11.138)", async () => {
    setMeetingRsvpMock.mockResolvedValue(true);
    cancelMeetingRsvpMock.mockResolvedValue(undefined);
    await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ dateOptionId }),
    });
    await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
      method: "DELETE",
      headers: { ...AUTH_HEADER, ...asAdmin() },
    });
    expect(setMeetingRsvpMock).toHaveBeenLastCalledWith(expect.objectContaining({ hideDrafts: false }));
    expect(cancelMeetingRsvpMock).toHaveBeenLastCalledWith(expect.objectContaining({ hideDrafts: false }));
  });

  it("returns 404 when the date is unavailable in the member's camp", async () => {
    setMeetingRsvpMock.mockResolvedValue(false);
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ dateOptionId }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 when the member does not take part in the meeting's event", async () => {
    setMeetingRsvpMock.mockRejectedValue(new MeetingRsvpNotParticipantErrorMock("not a participant"));
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, ...asMember(), "Content-Type": "application/json" },
      body: JSON.stringify({ dateOptionId }),
    });
    expect(res.status).toBe(403);
  });

  it("cancels the member response without requiring an admin role", async () => {
    cancelMeetingRsvpMock.mockResolvedValue(undefined);
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
      method: "DELETE",
      headers: { ...AUTH_HEADER, ...asMember() },
    });
    expect(res.status).toBe(200);
    expect(cancelMeetingRsvpMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG, meetingId: MEETING_ID, hideDrafts: true }),
    );
  });
});

describe("archived events are read-only (ADR-132, playa-0i3qp.11.2.57)", () => {
  const ARCHIVED = "66666666-6666-4666-8666-666666666666";
  const dateOptionId = "44444444-4444-4444-8444-444444444444";

  async function expectReadOnly(res: Response) {
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: ARCHIVED } });
  }

  it("refuses creating a meeting for an archived event", async () => {
    createMeetingMock.mockRejectedValue(new EventReadOnlyError(ARCHIVED));
    const res = await meetingsRouter.request("/meetings", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Kickoff", isMandatory: false, targetGroup: "all_members", dateOptions: [] }),
    });
    await expectReadOnly(res);
    expect(sendMeetingInvitationsMock).not.toHaveBeenCalled();
  });

  it("refuses archiving an archived event's meeting", async () => {
    deactivateMeetingMock.mockRejectedValue(new EventReadOnlyError(ARCHIVED));
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}`, {
      method: "DELETE",
      headers: { ...AUTH_HEADER, ...asAdmin() },
    });
    await expectReadOnly(res);
  });

  it("refuses a member response and its cancellation on an archived event's meeting", async () => {
    setMeetingRsvpMock.mockRejectedValue(new EventReadOnlyError(ARCHIVED));
    cancelMeetingRsvpMock.mockRejectedValue(new EventReadOnlyError(ARCHIVED));
    await expectReadOnly(
      await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
        method: "PUT",
        headers: { ...AUTH_HEADER, ...asMember(), "Content-Type": "application/json" },
        body: JSON.stringify({ dateOptionId }),
      }),
    );
    await expectReadOnly(
      await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
        method: "DELETE",
        headers: { ...AUTH_HEADER, ...asMember() },
      }),
    );
  });
});
