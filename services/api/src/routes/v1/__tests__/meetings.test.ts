import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listMeetingsMock = vi.fn();
const getMeetingByIdMock = vi.fn();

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
vi.mock("@playa-os/portal-data/meetings", () => ({
  setMeetingRsvp: (...args: unknown[]) => setMeetingRsvpMock(...args),
  cancelMeetingRsvp: (...args: unknown[]) => cancelMeetingRsvpMock(...args),
  createMeeting: (...args: unknown[]) => createMeetingMock(...args),
  sendMeetingInvitations: (...args: unknown[]) => sendMeetingInvitationsMock(...args),
  deactivateMeeting: (...args: unknown[]) => deactivateMeetingMock(...args),
}));

const { meetingsRouter } = await import("../meetings");
const { errorHandler } = await import("../../../middleware/error-handler");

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
    expect(listMeetingsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ year: 2026, limit: 51, offset: 0 }));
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
    expect(getMeetingByIdMock).toHaveBeenCalledWith(MEETING_ID, ORG);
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
    createMeetingMock.mockResolvedValue({ ok: false, code: "conflict", error: "No active camp year" });
    const res = await meetingsRouter.request("/meetings", {
      method: "POST",
      headers: { ...AUTH_HEADER, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(409);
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
      }),
    );
    expect(setMeetingRsvpMock.mock.calls[0][0].profileId).not.toBe("attacker-controlled");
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

  it("cancels the member response without requiring an admin role", async () => {
    cancelMeetingRsvpMock.mockResolvedValue(undefined);
    const res = await meetingsRouter.request(`/meetings/${MEETING_ID}/rsvp`, {
      method: "DELETE",
      headers: { ...AUTH_HEADER, ...asMember() },
    });
    expect(res.status).toBe(200);
    expect(cancelMeetingRsvpMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, meetingId: MEETING_ID }));
  });
});
