import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  key: vi.fn(),
  page: vi.fn(),
  operate: vi.fn(),
  resolveEventScope: vi.fn(),
  getActiveYear: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolveEventScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.getActiveYear }));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/auth")>()),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/members/accounts-admin", () => ({
  getAdminAccounts: m.page,
  operateAdminAccounts: m.operate,
}));
const { accountsAdminRouter } = await import("../accounts-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
accountsAdminRouter.onError(errorHandler);
const ID = "33333333-3333-4333-8333-333333333333";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.key.mockResolvedValue({ orgId: "org", keyId: "key", scopes: ["members:read", "members:write"], plan: "free" });
  m.page.mockResolvedValue({ duplicates: [], needsAttention: [], orphans: [] });
  m.operate.mockResolvedValue({ success: true });
  m.getActiveYear.mockResolvedValue({ year: 2041 });
  m.resolveEventScope.mockResolvedValue({ status: "annual", year: 2041 });
});
it("reads only the verified admin's camp", async () => {
  expect((await accountsAdminRouter.request("/admin/accounts", { headers })).status).toBe(200);
  expect(m.page).toHaveBeenCalledWith("org");
});
it("rejects ordinary members without querying sensitive accounts", async () => {
  asMember();
  expect((await accountsAdminRouter.request("/admin/accounts", { headers })).status).toBe(403);
  expect(m.page).not.toHaveBeenCalled();
});
it("binds actor to verified admin rather than a request body identity", async () => {
  const operation = { action: "delete", profileIds: [ID] };
  expect(
    (await accountsAdminRouter.request("/admin/accounts", { method: "POST", headers, body: JSON.stringify(operation) }))
      .status,
  ).toBe(200);
  expect(m.operate).toHaveBeenCalledWith("org", SELF_PROFILE_ID, operation);
});
it("rejects malformed IDs and asserted actor overrides", async () => {
  const response = await accountsAdminRouter.request("/admin/accounts", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "merge", primaryId: ID, duplicateId: ID, actorId: ID }),
  });
  expect(response.status).toBe(400);
  expect(m.operate).not.toHaveBeenCalled();
});
const EVENT = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "Spring",
  slug: "spring",
  startDate: "2041-05-01",
  endDate: "2041-05-04",
  status: "published",
};
function promote(body: Record<string, unknown>) {
  return accountsAdminRouter.request("/admin/accounts", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "promote", profileIds: [ID], ...body }),
  });
}
it("promotes into the requested event (playa-0i3qp.11.5.3)", async () => {
  m.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT });
  expect((await promote({ eventId: EVENT.id })).status).toBe(200);
  expect(m.resolveEventScope).toHaveBeenCalledWith({ orgId: "org", year: undefined, eventId: EVENT.id });
  expect(m.operate).toHaveBeenCalledWith("org", SELF_PROFILE_ID, {
    action: "promote",
    profileIds: [ID],
    scope: { eventId: EVENT.id, year: 2041 },
  });
});
it("promotes an unscoped request into the configured year when it has no event", async () => {
  expect((await promote({})).status).toBe(200);
  expect(m.resolveEventScope).toHaveBeenCalledWith({ orgId: "org", year: 2041, eventId: undefined });
  expect(m.operate).toHaveBeenCalledWith("org", SELF_PROFILE_ID, {
    action: "promote",
    profileIds: [ID],
    scope: { year: 2041 },
  });
});
it("answers 409 EVENT_REQUIRED when the configured year has several events", async () => {
  m.resolveEventScope.mockResolvedValue({
    status: "event_required",
    year: 2041,
    candidates: [EVENT, { ...EVENT, id: ID }],
  });
  const response = await promote({});
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED" });
  expect(m.operate).not.toHaveBeenCalled();
});
it("answers 409 EVENT_FULL with the seat counts when the promotion exceeds the event's capacity", async () => {
  const { EventFullError } = await import("@playa-os/portal-infra/errors");
  m.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT });
  m.operate.mockRejectedValue(new EventFullError({ eventId: EVENT.id, confirmed: 2, capacity: 2 }));
  const response = await promote({ eventId: EVENT.id });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    code: "EVENT_FULL",
    error: EventFullError.MESSAGE,
    details: { eventId: EVENT.id, confirmed: 2, capacity: 2 },
  });
});
it("answers 400 for an unscoped promote when no camp year is configured", async () => {
  m.getActiveYear.mockResolvedValue(null);
  expect((await promote({})).status).toBe(400);
  expect(m.operate).not.toHaveBeenCalled();
});
