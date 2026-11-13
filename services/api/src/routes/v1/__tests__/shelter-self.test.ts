import { beforeEach, describe, expect, it, vi } from "vitest";

import * as fixtures from "./hidden-event-fixtures";

const mocks = vi.hoisted(() => ({
  key: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  page: vi.fn(),
  activeYear: vi.fn(),
  resolveEventScope: vi.fn(),
}));
// No-scope requests read the configured active camp year, never the clock (ADR-132).
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: mocks.resolveEventScope,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: mocks.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth")),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/shelters/owner", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/shelters/owner")>(
    "@playa-os/portal-data/shelters/owner",
  )),
  createOwnedShelter: mocks.create,
  updateOwnedShelter: mocks.update,
  deleteOwnedShelter: mocks.remove,
}));
vi.mock("@playa-os/portal-data/shelters/member-page", () => ({ getMemberShelterPage: mocks.page }));
const { shelterSelfRouter } = await import("../shelter-self");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, MEMBER_HEADER, SELF_PROFILE_ID, SELF_SUB } = await import("./member-token-helpers");
shelterSelfRouter.onError(errorHandler);
const orgId = "11111111-1111-4111-8111-111111111111";
const shelterId = "22222222-2222-4222-8222-222222222222";
const key = { Authorization: "Bearer pk_live_test", "Content-Type": "application/json" };
const member = { ...key, ...MEMBER_HEADER };
const eventId = "abababab-abab-4bab-8bab-abababababab";
const event = {
  id: eventId,
  name: "Burn 2027",
  slug: "burn-2027",
  startDate: "2027-08-29",
  endDate: null,
  status: "published",
};
beforeEach(() => {
  vi.clearAllMocks();
  asMember();
  mocks.key.mockResolvedValue({ orgId, scopes: ["members:read", "members:write"], keyId: "key-1", plan: "free" });
  mocks.create.mockResolvedValue({ shelterId, shareUrl: null });
  mocks.page.mockResolvedValue({ currentAssignment: null, availableShelters: [], pendingInvites: [] });
  mocks.remove.mockResolvedValue({ shelterType: "tent" });
  mocks.activeYear.mockResolvedValue({ year: 2026 });
  mocks.resolveEventScope.mockReset();
  mocks.resolveEventScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
});
describe("self shelter API", () => {
  it("binds shelter owner and marketplace identity to the member token", async () => {
    const body = { shelterType: "tent", name: "Tent", maxOccupants: 2, completeWizard: true };
    const response = await shelterSelfRouter.request("/members/me/shelters", {
      method: "POST",
      headers: member,
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(
      { orgId, userId: SELF_PROFILE_ID, supabaseUserId: SELF_SUB },
      { ...body, year: 2026 },
    );
  });
  it("rejects client supplied ownership", async () => {
    const response = await shelterSelfRouter.request("/members/me/shelters", {
      method: "POST",
      headers: member,
      body: JSON.stringify({ shelterType: "tent", maxOccupants: 2, ownerUserId: "other" }),
    });
    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("requires member JWT for reads and writes", async () => {
    expect((await shelterSelfRouter.request("/members/me/shelters", { headers: key })).status).toBe(401);
    expect(
      (await shelterSelfRouter.request(`/members/me/shelters/${shelterId}`, { method: "DELETE", headers: key })).status,
    ).toBe(401);
    expect(mocks.page).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("passes explicit camp year with server-resolved self identity", async () => {
    const response = await shelterSelfRouter.request("/members/me/shelters?year=2027&userId=other", {
      headers: member,
    });
    expect(response.status).toBe(200);
    expect(mocks.page).toHaveBeenCalledWith({ orgId, userId: SELF_PROFILE_ID, scope: { year: 2027 } });
  });
  it("forbids mutations with read-only key scope", async () => {
    mocks.key.mockResolvedValue({ orgId, scopes: ["members:read"], keyId: "key-1", plan: "free" });
    expect(
      (await shelterSelfRouter.request(`/members/me/shelters/${shelterId}`, { method: "DELETE", headers: member }))
        .status,
    ).toBe(403);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
describe("self shelter event scope (ADR-132)", () => {
  it("answers 403 EVENT_READ_ONLY when the shelter's event is archived (playa-0i3qp.11.2.33)", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event });
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    mocks.create.mockRejectedValue(new EventReadOnlyError(eventId));
    const response = await shelterSelfRouter.request("/members/me/shelters", {
      method: "POST",
      headers: member,
      body: JSON.stringify({ shelterType: "tent", name: "Tent", maxOccupants: 2, eventId }),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId } });
  });
  it("creates an event shelter from an explicit eventId with the event year as its label", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event });
    const response = await shelterSelfRouter.request("/members/me/shelters", {
      method: "POST",
      headers: member,
      body: JSON.stringify({ shelterType: "tent", maxOccupants: 2, eventId }),
    });
    expect(response.status).toBe(201);
    expect(mocks.activeYear).not.toHaveBeenCalled();
    expect(mocks.create).toHaveBeenCalledWith(
      { orgId, userId: SELF_PROFILE_ID, supabaseUserId: SELF_SUB },
      { shelterType: "tent", maxOccupants: 2, year: 2027, eventId },
    );
  });
  it("resolves an unambiguous year to its single event on the member page", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event });
    const response = await shelterSelfRouter.request("/members/me/shelters?year=2027", { headers: member });
    expect(response.status).toBe(200);
    expect(mocks.page).toHaveBeenCalledWith({ orgId, userId: SELF_PROFILE_ID, scope: { eventId } });
  });
  it("reads an undated event's member page from eventId alone, without asking for a year", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    const response = await shelterSelfRouter.request(`/members/me/shelters?eventId=${eventId}`, { headers: member });
    expect(response.status).toBe(200);
    expect(mocks.page).toHaveBeenCalledWith({ orgId, userId: SELF_PROFILE_ID, scope: { eventId } });
  });
  it("returns 409 EVENT_REQUIRED for a year that matches two events", async () => {
    mocks.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [event, { ...event, id: "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd", slug: "regional-2027" }],
    });
    const response = await shelterSelfRouter.request("/members/me/shelters?year=2027", { headers: member });
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("EVENT_REQUIRED");
    expect(mocks.page).not.toHaveBeenCalled();
  });
  it("returns 404 for a foreign event and leaves the shelter alone", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event_not_found", eventId });
    const response = await shelterSelfRouter.request(`/members/me/shelters/${shelterId}?eventId=${eventId}`, {
      method: "DELETE",
      headers: member,
    });
    expect(response.status).toBe(404);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("passes the resolved event to id-keyed deletes", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event });
    const response = await shelterSelfRouter.request(`/members/me/shelters/${shelterId}?eventId=${eventId}`, {
      method: "DELETE",
      headers: member,
    });
    expect(response.status).toBe(200);
    expect(mocks.remove).toHaveBeenCalledWith({ orgId, userId: SELF_PROFILE_ID, hideDrafts: true }, shelterId, eventId);
  });
  it("asks for a scope when no active camp year is configured", async () => {
    mocks.activeYear.mockResolvedValue(null);
    const response = await shelterSelfRouter.request("/members/me/shelters", { headers: member });
    expect(response.status).toBe(400);
    expect(mocks.page).not.toHaveBeenCalled();
  });
});
describe("self shelter writes fast-fail on an archived event (playa-0i3qp.11.2.34)", () => {
  const archived = { ...event, status: "archived" };
  it.each([
    ["POST", "/members/me/shelters", { shelterType: "tent", maxOccupants: 2, eventId }],
    ["PATCH", `/members/me/shelters/${shelterId}?eventId=${eventId}`, { name: "Renamed" }],
    ["DELETE", `/members/me/shelters/${shelterId}?eventId=${eventId}`, undefined],
  ])("%s %s answers 403 EVENT_READ_ONLY before the owner write", async (method, path, body) => {
    // Arrange
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: archived });

    // Act
    const response = await shelterSelfRouter.request(path, {
      method,
      headers: member,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId } });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("refuses a year-only create whose only event is archived, never creating an annual shelter (Q6)", async () => {
    // Arrange
    mocks.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [archived] });

    // Act
    const response = await shelterSelfRouter.request("/members/me/shelters", {
      method: "POST",
      headers: member,
      body: JSON.stringify({ shelterType: "tent", maxOccupants: 2, year: 2027 }),
    });

    // Assert
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("keeps the member page readable on an archived event", async () => {
    // Arrange
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: archived });

    // Act
    const response = await shelterSelfRouter.request(`/members/me/shelters?eventId=${eventId}`, { headers: member });

    // Assert
    expect(response.status).toBe(200);
  });
});
describe("self shelter page hides draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const draft = { ...event, status: "draft" };
  it("answers a member's draft event like an unknown id", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    const response = await shelterSelfRouter.request(`/members/me/shelters?eventId=${eventId}`, { headers: member });
    expect(response.status).toBe(404);
    expect(mocks.page).not.toHaveBeenCalled();
  });
  it("reads a member's year whose only event is a draft as the annual year", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    const response = await shelterSelfRouter.request("/members/me/shelters?year=2027", { headers: member });
    expect(response.status).toBe(200);
    expect(mocks.page).toHaveBeenCalledWith({ orgId, userId: SELF_PROFILE_ID, scope: { year: 2027 } });
  });
  it("still reads a draft event for an active admin", async () => {
    asMember("admin");
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    const response = await shelterSelfRouter.request(`/members/me/shelters?eventId=${eventId}`, { headers: member });
    expect(response.status).toBe(200);
    expect(mocks.page).toHaveBeenCalledWith({ orgId, userId: SELF_PROFILE_ID, scope: { eventId } });
  });
});
describe("own shelter edits hide draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const draft = { ...event, status: "draft" };
  const path = `/members/me/shelters/${shelterId}?eventId=${eventId}`;
  it.each([
    ["PATCH", { method: "PATCH", body: JSON.stringify({ name: "Renamed" }) }],
    ["DELETE", { method: "DELETE" }],
  ] as const)("answers a member's %s under a draft event like an unknown id", async (_name, init) => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    const response = await shelterSelfRouter.request(path, { ...init, headers: member });
    expect(response.status).toBe(404);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("still deletes under a draft event for an active admin", async () => {
    asMember("admin");
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: draft });
    const response = await shelterSelfRouter.request(path, { method: "DELETE", headers: member });
    expect(response.status).toBe(200);
    expect(mocks.remove).toHaveBeenCalledWith(
      { orgId, userId: SELF_PROFILE_ID, hideDrafts: false },
      shelterId,
      eventId,
    );
  });
});

describe("POST /members/me/shelters checks event visibility first (ADR-128, playa-0i3qp.11.127)", () => {
  it("answers a hidden draft, an unknown id, a mismatched year and an undated draft with one 404", async () => {
    mocks.resolveEventScope.mockImplementation(fixtures.resolveHiddenEventFixture);
    const responses: Array<readonly [Response, string]> = [];
    for (const [, params, sent] of fixtures.HIDDEN_EVENT_CASES) {
      const res = await shelterSelfRouter.request("/members/me/shelters", {
        method: "POST",
        headers: member,
        body: JSON.stringify({ shelterType: "tent", maxOccupants: 2, ...params }),
      });
      responses.push([res, sent]);
    }
    await fixtures.expectSameHiddenEvent404(responses);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
