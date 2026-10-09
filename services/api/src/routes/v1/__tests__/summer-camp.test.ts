import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const { attendeesMock, listMock, getEventMock, getRsvpMock, upsertMock, cancelMock } = vi.hoisted(() => ({
  attendeesMock: vi.fn(),
  listMock: vi.fn(),
  getEventMock: vi.fn(),
  getRsvpMock: vi.fn(),
  upsertMock: vi.fn(),
  cancelMock: vi.fn(),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

vi.mock("@playa-os/portal-data/summer-camp/rsvp", () => ({
  listSummerCampAttendees: attendeesMock,
  listActiveSummerCampEvents: listMock,
  getSummerCampEvent: getEventMock,
  getSummerCampRsvp: getRsvpMock,
  upsertSummerCampRsvp: upsertMock,
  cancelSummerCampRsvp: cancelMock,
}));

vi.mock("@playa-os/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/auth")>();
  return {
    ...actual,
    verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
  };
});

const { summerCampRouter } = await import("../summer-camp");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER } = await import("./member-token-helpers");
const { ContractError } = await import("@playa-os/portal-data/contracts");
const { NotFoundError: ActionNotFoundError } = await import("@playa-os/portal-infra/errors");

summerCampRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "33333333-3333-4333-8333-333333333333";
const ORG_KEY = { Authorization: "Bearer pk_live_test" };
const MEMBER_HEADER_FULL = { ...ORG_KEY, ...MEMBER_HEADER };

beforeEach(() => {
  vi.clearAllMocks();
  asMember("member");
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-4222-8222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("GET /summer-camp/events", () => {
  it("lists active events", async () => {
    listMock.mockResolvedValue([
      {
        id: EVENT_ID,
        name: "Work Weekend",
        year: 2026,
        startDate: "2026-05-01",
        endDate: "2026-05-03",
        location: null,
        description: null,
        tagline: null,
        maxAttendees: 20,
        registrationDeadline: null,
        availableNights: ["2026-05-01"],
        costPerNight: "50.00",
      },
    ]);
    const res = await summerCampRouter.request("/summer-camp/events", { headers: MEMBER_HEADER_FULL });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<Record<string, unknown>>;
    expect(body[0]).toMatchObject({ id: EVENT_ID, availableNights: ["2026-05-01"] });
  });
});

describe("PUT /summer-camp/events/{id}/rsvp", () => {
  it("confirms an RSVP", async () => {
    upsertMock.mockResolvedValue({
      id: "r1",
      eventId: EVENT_ID,
      status: "confirmed",
      nightsAttending: [],
      isDayTripOnly: false,
      dietaryRestrictions: null,
      notes: null,
    });
    const res = await summerCampRouter.request(`/summer-camp/events/${EVENT_ID}/rsvp`, {
      method: "PUT",
      headers: { ...MEMBER_HEADER_FULL, "Content-Type": "application/json" },
      body: JSON.stringify({ nightsAttending: ["2026-05-01"] }),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Record<string, unknown>).status).toBe("confirmed");
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, eventId: EVENT_ID, nightsAttending: ["2026-05-01"] }),
    );
  });

  it("maps a ContractError (at capacity) to 409", async () => {
    upsertMock.mockRejectedValue(new ContractError("Event is at capacity (1 attendees)", "precondition"));
    const res = await summerCampRouter.request(`/summer-camp/events/${EVENT_ID}/rsvp`, {
      method: "PUT",
      headers: { ...MEMBER_HEADER_FULL, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(409);
  });

  it("maps an unknown event to 404", async () => {
    upsertMock.mockRejectedValue(new ActionNotFoundError("Summer camp event", EVENT_ID));
    const res = await summerCampRouter.request(`/summer-camp/events/${EVENT_ID}/rsvp`, {
      method: "PUT",
      headers: { ...MEMBER_HEADER_FULL, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(404);
  });

  it("rejects an org key with no member token", async () => {
    const res = await summerCampRouter.request(`/summer-camp/events/${EVENT_ID}/rsvp`, {
      method: "PUT",
      headers: { ...ORG_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(401);
  });
});

describe("DELETE /summer-camp/events/{id}/rsvp", () => {
  it("cancels the RSVP", async () => {
    cancelMock.mockResolvedValue({
      id: "r1",
      eventId: EVENT_ID,
      status: "cancelled",
      nightsAttending: [],
      isDayTripOnly: false,
      dietaryRestrictions: null,
      notes: null,
    });
    const res = await summerCampRouter.request(`/summer-camp/events/${EVENT_ID}/rsvp`, {
      method: "DELETE",
      headers: MEMBER_HEADER_FULL,
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Record<string, unknown>).status).toBe("cancelled");
  });
});

describe("summer camp cutover parity", () => {
  it("returns confirmed attendee presentation scoped to the org and event", async () => {
    attendeesMock.mockResolvedValue([
      {
        profileId: "member-1",
        nightsAttending: [],
        isDayTripOnly: true,
        profile: { name: "Sam", playaName: null, profilePhotoPath: null },
      },
    ]);
    const response = await summerCampRouter.request(`/summer-camp/events/${EVENT_ID}/attendees`, {
      headers: MEMBER_HEADER_FULL,
    });
    expect(response.status).toBe(200);
    expect(attendeesMock).toHaveBeenCalledWith(ORG_ID, EVENT_ID);
    expect(await response.json()).toHaveLength(1);
  });
  it("refuses attendee reads without the member credential", async () => {
    const response = await summerCampRouter.request(`/summer-camp/events/${EVENT_ID}/attendees`, { headers: ORG_KEY });
    expect(response.status).toBe(401);
    expect(attendeesMock).not.toHaveBeenCalled();
  });
});
