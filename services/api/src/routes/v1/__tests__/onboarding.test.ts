import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listChecklistItemsMock = vi.fn();
const listMemberCustomChecklistItemsMock = vi.fn();
const listOnboardingProgressMock = vi.fn();
const upsertOnboardingProgressMock = vi.fn();
const createCustomMock = vi.fn();
const updateCustomMock = vi.fn();
const deleteCustomMock = vi.fn();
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

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: (...args: unknown[]) => getActiveYearMock(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { eventParticipations: { findFirst: (...args: unknown[]) => eventParticipationFindFirstMock(...args) } },
  },
}));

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
