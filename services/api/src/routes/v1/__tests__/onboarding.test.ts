import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listChecklistItemsMock = vi.fn();
const listMemberCustomChecklistItemsMock = vi.fn();
const listOnboardingProgressMock = vi.fn();
const upsertOnboardingProgressMock = vi.fn();
const createCustomMock = vi.fn();
const updateCustomMock = vi.fn();
const deleteCustomMock = vi.fn();
const writerSeesDraftsMock = vi.fn();
const getActiveYearMock = vi.fn();
const eventParticipationFindFirstMock = vi.fn().mockResolvedValue({ id: "participation-1" });

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listChecklistItems: listChecklistItemsMock,
    listMemberCustomChecklistItems: listMemberCustomChecklistItemsMock,
    listOnboardingProgress: listOnboardingProgressMock,
    upsertOnboardingProgress: upsertOnboardingProgressMock,
    createMemberCustomChecklistItem: createCustomMock,
    updateMemberCustomChecklistItem: updateCustomMock,
    deleteMemberCustomChecklistItem: deleteCustomMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => getActiveYearMock(...args),
}));

// Scope resolution reads events; the default stands in for an org whose years have no event.
// The caller-aware resolver's draft rule is pinned in lib/event-scope.test.ts; here it records
// whether the caller sees drafts and delegates to the scope mock.
const resolveScopeMock = vi.hoisted(() => vi.fn());
const seesDraftsMock = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/event-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/event-scope")>();
  return {
    ...actual,
    resolveCallerRequestEventScope: (orgId: string, params: unknown, seesDrafts: boolean, options: unknown) => {
      seesDraftsMock(seesDrafts);
      return resolveScopeMock(orgId, params, options);
    },
  };
});
const defaultScope = async (_orgId: string, params: { year?: number; eventId?: string }) =>
  params.eventId
    ? { kind: "event", event: { id: params.eventId, name: "Event", slug: "event", startDate: null } }
    : { kind: "annual", year: params.year };

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { eventParticipations: { findFirst: (...args: unknown[]) => eventParticipationFindFirstMock(...args) } },
  },
}));

// The writers' lock order is pinned in portal-data's member-checklist-writes.test.ts; here they
// delegate to the db mocks so the route's mapping (scope, ownership, 404s) stays under test.
vi.mock("@playa-os/portal-data/onboarding/member-checklist-writes", async () => {
  const { NotFoundError } = await import("@playa-os/portal-infra/errors");
  type Actor = { orgId: string; profileId: string; seesDrafts: boolean };
  const requireParticipation = async (scope: { eventId?: string } | { year: number }) => {
    if ("eventId" in scope && !(await eventParticipationFindFirstMock())) {
      throw new NotFoundError("Event participation");
    }
  };
  return {
    setOwnOnboardingProgress: async (
      actor: Actor,
      input: { itemId: string; completed: boolean; scope: { eventId: string } | { year: number } },
    ) => {
      writerSeesDraftsMock(actor.seesDrafts);
      await requireParticipation(input.scope);
      return upsertOnboardingProgressMock({
        orgId: actor.orgId,
        userId: actor.profileId,
        itemId: input.itemId,
        completed: input.completed,
        ...input.scope,
      });
    },
    createOwnCustomChecklistItem: async (
      actor: Actor,
      input: { categoryId: string; name: string; scope: { eventId: string } | { year: number } },
    ) => {
      writerSeesDraftsMock(actor.seesDrafts);
      await requireParticipation(input.scope);
      return createCustomMock({
        orgId: actor.orgId,
        userId: actor.profileId,
        categoryId: input.categoryId,
        name: input.name,
        ...input.scope,
      });
    },
    updateOwnCustomChecklistItem: (actor: Actor, input: { itemId: string; completed: boolean }) => {
      writerSeesDraftsMock(actor.seesDrafts);
      return updateCustomMock({
        orgId: actor.orgId,
        userId: actor.profileId,
        itemId: input.itemId,
        completed: input.completed,
      });
    },
    deleteOwnCustomChecklistItem: (actor: Actor, input: { itemId: string }) => {
      writerSeesDraftsMock(actor.seesDrafts);
      return deleteCustomMock({ orgId: actor.orgId, userId: actor.profileId, itemId: input.itemId });
    },
  };
});

const { onboardingRouter } = await import("../onboarding");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

onboardingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };

beforeEach(() => {
  vi.clearAllMocks();
  getActiveYearMock.mockReset();
  getActiveYearMock.mockResolvedValue({ year: 2026 });
  resolveScopeMock.mockReset().mockImplementation(defaultScope);
  eventParticipationFindFirstMock.mockReset().mockResolvedValue({ id: "participation-1" });
  asAdmin();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["onboarding:read", "onboarding:write"],
    plan: "free",
  });
});

describe("GET /onboarding/checklist", () => {
  it("lists checklist items scoped to the key's org", async () => {
    listChecklistItemsMock.mockResolvedValueOnce([
      {
        id: "item-1",
        orgId: ORG,
        name: "Sign waiver",
        notes: null,
        priority: "must",
        firstTimerOnly: false,
        sortOrder: 0,
        checklistCategory: { id: "cat-1", name: "Paperwork", sortOrder: 0 },
      },
    ]);
    const res = await onboardingRouter.request("/onboarding/checklist", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ name: string; priority: string | null }> };
    expect(body.data[0].name).toBe("Sign waiver");
    expect(body.data[0].priority).toBe("must");
    expect(listChecklistItemsMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ limit: 51, offset: 0 }));
  });

  it("returns 403 when the key lacks onboarding:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await onboardingRouter.request("/onboarding/checklist", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("GET /onboarding/progress", () => {
  it("lists progress filtered by user and year", async () => {
    const userId = "44444444-4444-4444-8444-444444444444";
    listOnboardingProgressMock.mockResolvedValueOnce([
      { id: "p1", orgId: ORG, userId, itemId: "item-1", eventId: null, year: 2026, completed: true },
    ]);
    const res = await onboardingRouter.request(`/onboarding/progress?userId=${userId}&year=2026`, {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(listOnboardingProgressMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ userId, year: 2026, limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks onboarding:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await onboardingRouter.request("/onboarding/progress", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });
});

describe("member scoping (PLA-1195)", () => {
  it("GET /onboarding/checklist stays org-level: an org key alone is enough", async () => {
    listChecklistItemsMock.mockResolvedValueOnce([]);
    const res = await onboardingRouter.request("/onboarding/checklist", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
  });

  it("GET /onboarding/progress returns 401 with an org key but no member token", async () => {
    const res = await onboardingRouter.request("/onboarding/progress", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(listOnboardingProgressMock).not.toHaveBeenCalled();
  });

  it("pins a non-admin member's progress to their own rows", async () => {
    listOnboardingProgressMock.mockResolvedValue([]);
    await onboardingRouter.request("/onboarding/progress", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(listOnboardingProgressMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ userId: SELF_PROFILE_ID }));
  });

  it("returns 403 when a non-admin member asks for someone else's progress", async () => {
    const res = await onboardingRouter.request(`/onboarding/progress?userId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listOnboardingProgressMock).not.toHaveBeenCalled();
  });
});

describe("PUT /onboarding/progress/{itemId} (PLA-1259)", () => {
  const ITEM = "99999999-9999-4999-8999-999999999999";

  it("upserts progress for the acting member", async () => {
    upsertOnboardingProgressMock.mockResolvedValue({
      ok: true,
      value: {
        id: "p1",
        orgId: ORG,
        userId: SELF_PROFILE_ID,
        itemId: ITEM,
        eventId: null,
        year: 2026,
        completed: true,
      },
    });
    const res = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true, year: 2026 }),
    });
    expect(res.status).toBe(200);
    expect(upsertOnboardingProgressMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG, userId: SELF_PROFILE_ID, itemId: ITEM, completed: true, year: 2026 }),
    );
  });

  it("defaults the year to the camp's configured active year, never the clock", async () => {
    getActiveYearMock.mockResolvedValueOnce({ year: 2031 });
    upsertOnboardingProgressMock.mockResolvedValue({
      ok: true,
      value: {
        id: "p1",
        orgId: ORG,
        userId: SELF_PROFILE_ID,
        itemId: ITEM,
        eventId: null,
        year: 2031,
        completed: false,
      },
    });
    const res = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: false }),
    });
    expect(res.status).toBe(200);
    expect(getActiveYearMock).toHaveBeenCalledWith(ORG);
    expect(upsertOnboardingProgressMock).toHaveBeenCalledWith(expect.objectContaining({ year: 2031 }));
  });

  it("returns 400 without writing when neither year nor eventId is sent and no year is configured", async () => {
    getActiveYearMock.mockResolvedValueOnce(null);
    const res = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
    expect(upsertOnboardingProgressMock).not.toHaveBeenCalled();
  });

  it("uses an explicit year without reading the configured year", async () => {
    upsertOnboardingProgressMock.mockResolvedValue({
      ok: true,
      value: {
        id: "p1",
        orgId: ORG,
        userId: SELF_PROFILE_ID,
        itemId: ITEM,
        eventId: null,
        year: 2025,
        completed: true,
      },
    });
    await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true, year: 2025 }),
    });
    expect(getActiveYearMock).not.toHaveBeenCalled();
    expect(upsertOnboardingProgressMock).toHaveBeenCalledWith(expect.objectContaining({ year: 2025 }));
  });

  it("writes progress to an event without assigning an annual year", async () => {
    const eventId = "88888888-8888-4888-8888-888888888888";
    upsertOnboardingProgressMock.mockResolvedValue({
      ok: true,
      value: {
        id: "p-event",
        orgId: ORG,
        userId: SELF_PROFILE_ID,
        itemId: ITEM,
        eventId,
        year: null,
        completed: true,
      },
    });
    const res = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true, eventId }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ eventId, year: null });
    expect(upsertOnboardingProgressMock).toHaveBeenCalledWith(
      expect.objectContaining({ eventId, userId: SELF_PROFILE_ID, itemId: ITEM }),
    );
  });

  it("returns 404 without writing when the acting member does not participate in the event", async () => {
    eventParticipationFindFirstMock.mockResolvedValueOnce(undefined);
    const eventId = "88888888-8888-4888-8888-888888888888";
    const res = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true, eventId }),
    });
    expect(res.status).toBe(404);
    expect(upsertOnboardingProgressMock).not.toHaveBeenCalled();
  });

  describe("a year-based write resolves its scope as a write (ADR-132)", () => {
    const eventId = "88888888-8888-4888-8888-888888888888";
    const put = (body: Record<string, unknown>) =>
      onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
        method: "PUT",
        headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

    it("writes a year's one event, checking the member's participation in it", async () => {
      resolveScopeMock.mockResolvedValue({
        kind: "event",
        event: { id: eventId, name: "Event", slug: "event", startDate: "2026-08-25" },
      });
      upsertOnboardingProgressMock.mockResolvedValue({
        ok: true,
        value: { id: "p", orgId: ORG, userId: SELF_PROFILE_ID, itemId: ITEM, eventId, year: null, completed: true },
      });
      expect((await put({ completed: true, year: 2026 })).status).toBe(200);
      expect(resolveScopeMock).toHaveBeenCalledWith(ORG, { year: 2026, eventId: undefined }, { access: "write" });
      expect(eventParticipationFindFirstMock).toHaveBeenCalled();
      expect(upsertOnboardingProgressMock).toHaveBeenCalledWith(expect.objectContaining({ eventId }));
      expect(upsertOnboardingProgressMock).not.toHaveBeenCalledWith(expect.objectContaining({ year: 2026 }));
    });

    it("refuses a year whose one event the member does not participate in", async () => {
      resolveScopeMock.mockResolvedValue({
        kind: "event",
        event: { id: eventId, name: "Event", slug: "event", startDate: "2026-08-25" },
      });
      eventParticipationFindFirstMock.mockResolvedValueOnce(undefined);
      expect((await put({ completed: true, year: 2026 })).status).toBe(404);
      expect(upsertOnboardingProgressMock).not.toHaveBeenCalled();
    });

    it("answers 403 EVENT_READ_ONLY for a year whose event is archived", async () => {
      const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
      resolveScopeMock.mockRejectedValue(new EventReadOnlyError(eventId));
      const res = await put({ completed: true, year: 2026 });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
      expect(upsertOnboardingProgressMock).not.toHaveBeenCalled();
    });

    it("answers 409 EVENT_REQUIRED for a year with more than one event", async () => {
      const { EventRequiredError } = await import("../../../lib/errors");
      resolveScopeMock.mockRejectedValue(new EventRequiredError(2026, []));
      const res = await put({ completed: true, year: 2026 });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED" });
      expect(upsertOnboardingProgressMock).not.toHaveBeenCalled();
    });

    it("writes an undated event by eventId alone, with no year label (#2366 review)", async () => {
      resolveScopeMock.mockResolvedValue({
        kind: "event",
        event: { id: eventId, name: "Undated", slug: "undated", startDate: null },
      });
      upsertOnboardingProgressMock.mockResolvedValue({
        ok: true,
        value: { id: "p", orgId: ORG, userId: SELF_PROFILE_ID, itemId: ITEM, eventId, year: null, completed: true },
      });
      expect((await put({ completed: true, eventId })).status).toBe(200);
      expect(resolveScopeMock).toHaveBeenCalledWith(ORG, { year: undefined, eventId }, { access: "write" });
      expect(eventParticipationFindFirstMock).toHaveBeenCalled();
      expect(upsertOnboardingProgressMock).toHaveBeenCalledWith(expect.objectContaining({ eventId }));
    });

    it("reads a year-based save back with the same year: both resolve to the event's rows", async () => {
      resolveScopeMock.mockResolvedValue({
        kind: "event",
        event: { id: eventId, name: "Event", slug: "event", startDate: "2026-08-25" },
      });
      const saved = {
        id: "p",
        orgId: ORG,
        userId: SELF_PROFILE_ID,
        itemId: ITEM,
        eventId,
        year: null,
        completed: true,
      };
      upsertOnboardingProgressMock.mockResolvedValue({ ok: true, value: saved });
      listOnboardingProgressMock.mockResolvedValue([saved]);

      expect((await put({ completed: true, year: 2026 })).status).toBe(200);
      const res = await onboardingRouter.request("/onboarding/progress?year=2026", { headers: AUTH_HEADER });

      expect(res.status).toBe(200);
      expect(resolveScopeMock).toHaveBeenLastCalledWith(ORG, { year: 2026, eventId: undefined }, { access: "read" });
      const filters = listOnboardingProgressMock.mock.calls[0]?.[1];
      expect(filters).toMatchObject({ eventId });
      expect(filters).not.toHaveProperty("year");
      expect((await res.json()).data).toEqual([saved]);
    });

    it("answers 409 EVENT_REQUIRED on a read of an ambiguous year, as the write does", async () => {
      const { EventRequiredError } = await import("../../../lib/errors");
      resolveScopeMock.mockRejectedValue(new EventRequiredError(2026, []));
      const res = await onboardingRouter.request("/onboarding/progress?year=2026", { headers: AUTH_HEADER });
      expect(res.status).toBe(409);
      expect(listOnboardingProgressMock).not.toHaveBeenCalled();
    });

    it("keeps the unfiltered list for a read with neither year nor eventId", async () => {
      listOnboardingProgressMock.mockResolvedValue([]);
      expect((await onboardingRouter.request("/onboarding/progress", { headers: AUTH_HEADER })).status).toBe(200);
      expect(resolveScopeMock).not.toHaveBeenCalled();
      const filters = listOnboardingProgressMock.mock.calls[0]?.[1];
      expect(filters).not.toHaveProperty("year");
      expect(filters).not.toHaveProperty("eventId");
    });
  });

  it("returns 404 when the item is not in the key's org", async () => {
    upsertOnboardingProgressMock.mockResolvedValue({ ok: false, code: "not_found" });
    const res = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 when the key lacks onboarding:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: ["onboarding:read"], plan: "free" });
    const res = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true }),
    });
    expect(res.status).toBe(403);
    expect(upsertOnboardingProgressMock).not.toHaveBeenCalled();
  });

  it("returns 401 with an org key but no member token", async () => {
    const res = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true }),
    });
    expect(res.status).toBe(401);
  });

  it("returns 400 for a non-uuid item id", async () => {
    const res = await onboardingRouter.request("/onboarding/progress/not-a-uuid", {
      method: "PUT",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true }),
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /onboarding/custom-items (PLA-1340)", () => {
  it("lets an admin list the camp's custom items", async () => {
    listMemberCustomChecklistItemsMock.mockResolvedValueOnce([
      {
        id: "custom-1",
        orgId: ORG,
        userId: SELF_PROFILE_ID,
        categoryId: "cat-1",
        name: "Bring extra socks",
        completed: false,
        eventId: null,
        year: 2026,
      },
    ]);
    const res = await onboardingRouter.request("/onboarding/custom-items?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ name: string; categoryId: string }> };
    expect(body.data[0]).toMatchObject({ name: "Bring extra socks", categoryId: "cat-1" });
    expect(listMemberCustomChecklistItemsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ userId: undefined, year: 2026, limit: 51, offset: 0 }),
    );
  });

  it("pins a non-admin member to their own rows", async () => {
    listMemberCustomChecklistItemsMock.mockResolvedValueOnce([]);
    await onboardingRouter.request("/onboarding/custom-items", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(listMemberCustomChecklistItemsMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ userId: SELF_PROFILE_ID }),
    );
  });

  it("returns 401 without a member token", async () => {
    const res = await onboardingRouter.request("/onboarding/custom-items", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(listMemberCustomChecklistItemsMock).not.toHaveBeenCalled();
  });
});

describe("custom checklist writes", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const item = {
    id,
    orgId: ORG,
    userId: SELF_PROFILE_ID,
    categoryId: id,
    name: "Socks",
    completed: false,
    eventId: null,
    year: 2027,
  };
  const headers = { ...AUTH_HEADER, "Content-Type": "application/json" };
  it("creates for acting member and explicit camp year", async () => {
    createCustomMock.mockResolvedValue(item);
    const response = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: " Socks ", year: 2027 }),
    });
    expect(response.status).toBe(201);
    expect(createCustomMock).toHaveBeenCalledWith({
      orgId: ORG,
      userId: SELF_PROFILE_ID,
      categoryId: id,
      name: "Socks",
      year: 2027,
    });
  });
  it("creates a year's item in that year's one event, as a write", async () => {
    const eventId = "88888888-8888-4888-8888-888888888888";
    resolveScopeMock.mockResolvedValue({
      kind: "event",
      event: { id: eventId, name: "Event", slug: "event", startDate: "2027-08-25" },
    });
    createCustomMock.mockResolvedValue({ ...item, eventId, year: null });
    const response = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: "Socks", year: 2027 }),
    });
    expect(response.status).toBe(201);
    expect(resolveScopeMock).toHaveBeenCalledWith(ORG, { year: 2027, eventId: undefined }, { access: "write" });
    expect(createCustomMock).toHaveBeenCalledWith(expect.objectContaining({ eventId }));
    expect(createCustomMock).not.toHaveBeenCalledWith(expect.objectContaining({ year: 2027 }));
  });

  it("answers 409 EVENT_REQUIRED for a create in a year with more than one event", async () => {
    const { EventRequiredError } = await import("../../../lib/errors");
    resolveScopeMock.mockRejectedValue(new EventRequiredError(2027, []));
    const response = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: "Socks", year: 2027 }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(createCustomMock).not.toHaveBeenCalled();
  });

  it("creates an event-scoped item without an annual year", async () => {
    const eventId = "88888888-8888-4888-8888-888888888888";
    createCustomMock.mockResolvedValue({ ...item, eventId, year: null });
    const response = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: " Socks ", eventId }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ eventId, year: null });
    expect(createCustomMock).toHaveBeenCalledWith({
      orgId: ORG,
      userId: SELF_PROFILE_ID,
      categoryId: id,
      name: "Socks",
      eventId,
    });
  });

  it("creates in an undated event by eventId alone (#2366 review)", async () => {
    const eventId = "88888888-8888-4888-8888-888888888888";
    resolveScopeMock.mockResolvedValue({
      kind: "event",
      event: { id: eventId, name: "Undated", slug: "undated", startDate: null },
    });
    createCustomMock.mockResolvedValue({ ...item, eventId, year: null });
    const response = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: "Socks", eventId }),
    });
    expect(response.status).toBe(201);
    expect(resolveScopeMock).toHaveBeenCalledWith(ORG, { year: undefined, eventId }, { access: "write" });
    expect(eventParticipationFindFirstMock).toHaveBeenCalled();
  });

  it("reads a year-based create back with the same year (#2366 review)", async () => {
    const eventId = "88888888-8888-4888-8888-888888888888";
    resolveScopeMock.mockResolvedValue({
      kind: "event",
      event: { id: eventId, name: "Event", slug: "event", startDate: "2027-08-25" },
    });
    const created = { ...item, eventId, year: null };
    createCustomMock.mockResolvedValue(created);
    listMemberCustomChecklistItemsMock.mockResolvedValue([created]);

    const post = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: "Socks", year: 2027 }),
    });
    const get = await onboardingRouter.request("/onboarding/custom-items?year=2027", { headers: AUTH_HEADER });

    expect(post.status).toBe(201);
    expect(get.status).toBe(200);
    const filters = listMemberCustomChecklistItemsMock.mock.calls[0]?.[1];
    expect(filters).toMatchObject({ eventId });
    expect(filters).not.toHaveProperty("year");
    expect((await get.json()).data).toHaveLength(1);
  });
  it("returns 409 when a duplicate event custom item conflicts with the unique index", async () => {
    createCustomMock.mockRejectedValueOnce({ code: "23505" });
    const eventId = "88888888-8888-4888-8888-888888888888";
    const response = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: "Socks", eventId }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "CONFLICT" });
  });
  it("returns 404 without creating when the acting member does not participate in the event", async () => {
    eventParticipationFindFirstMock.mockResolvedValueOnce(undefined);
    const eventId = "88888888-8888-4888-8888-888888888888";
    const response = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: "Socks", eventId }),
    });
    expect(response.status).toBe(404);
    expect(createCustomMock).not.toHaveBeenCalled();
  });
  it("requires a year and rejects client identity", async () => {
    for (const body of [
      { categoryId: id, name: "Socks" },
      { categoryId: id, name: "Socks", year: 2027, userId: OTHER_PROFILE_ID },
    ]) {
      const response = await onboardingRouter.request("/onboarding/custom-items", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(400);
    }
    expect(createCustomMock).not.toHaveBeenCalled();
  });
  it("returns 404 for foreign category", async () => {
    createCustomMock.mockResolvedValue(null);
    const response = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: id, name: "Socks", year: 2027 }),
    });
    expect(response.status).toBe(404);
  });
  it.each(["PATCH", "DELETE"])("%s pins even admins to their own items", async (method) => {
    updateCustomMock.mockResolvedValue(item);
    deleteCustomMock.mockResolvedValue({ id });
    const response = await onboardingRouter.request(`/onboarding/custom-items/${id}`, {
      method,
      headers,
      ...(method === "PATCH" ? { body: JSON.stringify({ completed: true }) } : {}),
    });
    expect(response.status).toBe(200);
    expect(method === "PATCH" ? updateCustomMock : deleteCustomMock).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG, userId: SELF_PROFILE_ID, itemId: id }),
    );
  });
  it.each(["PATCH", "DELETE"])("%s rejects foreign or missing item", async (method) => {
    updateCustomMock.mockResolvedValue(null);
    deleteCustomMock.mockResolvedValue(null);
    const response = await onboardingRouter.request(`/onboarding/custom-items/${id}`, {
      method,
      headers,
      ...(method === "PATCH" ? { body: JSON.stringify({ completed: false }) } : {}),
    });
    expect(response.status).toBe(404);
  });
  it.each(["POST", "PATCH", "DELETE"])("%s requires member and write scope", async (method) => {
    const url = `/onboarding/custom-items${method === "POST" ? "" : `/${id}`}`;
    const body = method === "POST" ? { categoryId: id, name: "Socks", year: 2027 } : { completed: true };
    const request = {
      method,
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      ...(method !== "DELETE" ? { body: JSON.stringify(body) } : {}),
    };
    expect((await onboardingRouter.request(url, request)).status).toBe(401);
    validateApiKeyMock.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["onboarding:read"], plan: "free" });
    expect((await onboardingRouter.request(url, { ...request, headers })).status).toBe(403);
  });
});

describe("archived event writes (ADR-132, playa-0i3qp.11.3.6)", () => {
  const ITEM = "99999999-9999-4999-8999-999999999999";
  const eventId = "88888888-8888-4888-8888-888888888888";
  const headers = { ...AUTH_HEADER, "Content-Type": "application/json" };

  it.each([
    [
      "progress",
      () => upsertOnboardingProgressMock,
      `/onboarding/progress/${ITEM}`,
      "PUT",
      { completed: true, eventId },
    ],
    [
      "custom item",
      () => createCustomMock,
      "/onboarding/custom-items",
      "POST",
      { categoryId: ITEM, name: "S", eventId },
    ],
  ])("answers a %s write to an archived event with 403 EVENT_READ_ONLY", async (_name, mock, path, method, body) => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    mock().mockRejectedValueOnce(new EventReadOnlyError(eventId));
    const res = await onboardingRouter.request(path, { method, headers, body: JSON.stringify(body) });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
  });
});

describe("drafts are admin-only for checklist scope (ADR-128, playa-0i3qp.11.127)", () => {
  const ITEM = "99999999-9999-4999-8999-999999999999";
  const draftId = "77777777-7777-4777-8777-777777777777";
  const json = (headers: Record<string, string>) => ({
    ...ORG_KEY_ONLY,
    ...headers,
    "Content-Type": "application/json",
  });

  it("resolves a non-admin member's writes and reads without drafts", async () => {
    upsertOnboardingProgressMock.mockResolvedValue({ ok: true, value: {} });
    const member = asMember();
    await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: json(member),
      body: JSON.stringify({ completed: true, eventId: draftId }),
    });
    await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers: json(member),
      body: JSON.stringify({ categoryId: ITEM, name: "Socks", eventId: draftId }),
    });
    listOnboardingProgressMock.mockResolvedValue([]);
    listMemberCustomChecklistItemsMock.mockResolvedValue([]);
    await onboardingRouter.request(`/onboarding/progress?eventId=${draftId}`, {
      headers: { ...ORG_KEY_ONLY, ...member },
    });
    await onboardingRouter.request(`/onboarding/custom-items?eventId=${draftId}`, {
      headers: { ...ORG_KEY_ONLY, ...member },
    });
    expect(seesDraftsMock.mock.calls).toEqual([[false], [false], [false], [false]]);
  });

  it("keeps an active admin on the unfiltered resolution", async () => {
    upsertOnboardingProgressMock.mockResolvedValue({ ok: true, value: {} });
    await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: json(asAdmin()),
      body: JSON.stringify({ completed: true, eventId: draftId }),
    });
    expect(seesDraftsMock).toHaveBeenCalledWith(true);
  });

  it("answers a hidden event 404 Event not found and writes nothing", async () => {
    const { NotFoundError: ApiNotFoundError } = await import("../../../lib/errors");
    resolveScopeMock.mockRejectedValue(new ApiNotFoundError("Event", draftId));
    const member = asMember();
    const put = await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers: json(member),
      body: JSON.stringify({ completed: true, eventId: draftId }),
    });
    const post = await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers: json(member),
      body: JSON.stringify({ categoryId: ITEM, name: "Socks", eventId: draftId }),
    });
    for (const response of [put, post]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining("Event") });
    }
    expect(upsertOnboardingProgressMock).not.toHaveBeenCalled();
    expect(createCustomMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a member", asMember, false],
    ["an active admin", asAdmin, true],
  ])("tells every checklist writer whether %s sees drafts", async (_label, as, seesDrafts) => {
    upsertOnboardingProgressMock.mockResolvedValue({ ok: true, value: {} });
    createCustomMock.mockResolvedValue({ id: ITEM });
    updateCustomMock.mockResolvedValue({ id: ITEM });
    deleteCustomMock.mockResolvedValue({ id: ITEM });
    const headers = json(as());
    await onboardingRouter.request(`/onboarding/progress/${ITEM}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ completed: true, eventId: draftId }),
    });
    await onboardingRouter.request("/onboarding/custom-items", {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryId: ITEM, name: "Socks", eventId: draftId }),
    });
    await onboardingRouter.request(`/onboarding/custom-items/${ITEM}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ completed: true }),
    });
    await onboardingRouter.request(`/onboarding/custom-items/${ITEM}`, { method: "DELETE", headers });
    expect(writerSeesDraftsMock.mock.calls).toEqual([[seesDrafts], [seesDrafts], [seesDrafts], [seesDrafts]]);
  });
});

describe("all-years checklist lists hide draft-event rows (ADR-128, playa-0i3qp.11.127)", () => {
  it.each([
    ["/onboarding/progress", () => listOnboardingProgressMock],
    ["/onboarding/custom-items", () => listMemberCustomChecklistItemsMock],
  ])("GET %s with no scope asks the query to leave a member's draft rows out", async (path, list) => {
    list().mockResolvedValue([]);
    await onboardingRouter.request(path, { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(list()).toHaveBeenCalledWith(ORG, expect.objectContaining({ hideDraftEvents: true }));
  });

  it.each([
    ["/onboarding/progress", () => listOnboardingProgressMock],
    ["/onboarding/custom-items", () => listMemberCustomChecklistItemsMock],
  ])("GET %s keeps draft rows for an active admin", async (path, list) => {
    list().mockResolvedValue([]);
    await onboardingRouter.request(path, { headers: { ...ORG_KEY_ONLY, ...asAdmin() } });
    expect(list()).toHaveBeenCalledWith(ORG, expect.objectContaining({ hideDraftEvents: false }));
  });
});
