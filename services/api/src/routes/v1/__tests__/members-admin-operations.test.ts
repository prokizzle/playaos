import { beforeEach, describe, expect, it, vi } from "vitest";

const validate = vi.fn();
const run = vi.fn();
const imported = vi.fn();
const history = vi.fn();
const exported = vi.fn();
const detail = vi.fn();
const resolveScope = vi.hoisted(() => vi.fn());
const activeYear = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: validate,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/auth")>()),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/members/admin-operations", async () => {
  const { AdminMemberError } = await import("@playa-os/portal-data/members/admin-member-permissions");
  return {
    AdminMemberError,
    runAdminMemberOperation: run,
    getAdminMemberHistory: history,
    getAdminMemberDetail: detail,
  };
});
vi.mock("@playa-os/portal-data/members/admin-export", () => ({ getAdminMemberExport: exported }));
vi.mock("@playa-os/portal-data/members/admin-import", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/portal-data/members/admin-import")>(
    "@playa-os/portal-data/members/admin-import",
  )),
  runAdminImportOperation: imported,
}));
const { membersAdminOperationsRouter: router } = await import("../members-admin-operations");
const { memberSelfProfileFieldsSchema } = await import("@playa-os/portal-data/members/self-profile");
/** A profile with every field null, so the detail response schema accepts it. */
const emptyProfile = {
  ...Object.fromEntries(Object.keys(memberSelfProfileFieldsSchema.shape).map((key) => [key, null])),
  id: "66666666-6666-4666-8666-666666666666",
  referralCode: "REF",
};
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");
router.onError(errorHandler);
const ORG = "11111111-1111-4111-8111-111111111111";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  validate.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["members:read", "members:write"], plan: "free" });
  run.mockResolvedValue({ success: true });
  history.mockResolvedValue([]);
  exported.mockResolvedValue([]);
  detail.mockResolvedValue({ profile: emptyProfile, campYear: null, yearsAttended: [] });
  activeYear.mockResolvedValue({ year: 2027 });
  resolveScope.mockReset();
  resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
});
it("rejects org key alone and ordinary members before mutations", async () => {
  for (const auth of [{ Authorization: "Bearer pk_live_test" }, headers]) {
    asMember();
    const res = await router.request("/members/admin/operation", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", profileId: OTHER_PROFILE_ID }),
    });
    expect([401, 403]).toContain(res.status);
  }
  expect(run).not.toHaveBeenCalled();
});
it("passes only authenticated tenant and actor to the operation", async () => {
  const payload = { action: "role", profileId: OTHER_PROFILE_ID, role: "member" };
  const res = await router.request("/members/admin/operation", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  expect(res.status).toBe(200);
  expect(run).toHaveBeenCalledWith({ orgId: ORG, profileId: SELF_PROFILE_ID }, payload, expect.any(Function));
});
it("rejects injected tenant and arbitrary profile fields", async () => {
  const res = await router.request("/members/admin/operation", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "profile", profileId: OTHER_PROFILE_ID, profile: { role: "admin" }, orgId: ORG }),
  });
  expect(res.status).toBe(400);
  expect(run).not.toHaveBeenCalled();
});
it("requires read scope and admin for export and history", async () => {
  asMember();
  expect((await router.request("/members/admin/export?year=2027", { headers })).status).toBe(403);
  expect(exported).not.toHaveBeenCalled();
  asAdmin();
  expect((await router.request(`/members/admin/${OTHER_PROFILE_ID}/history`, { headers })).status).toBe(200);
  expect(history).toHaveBeenCalledWith(ORG, OTHER_PROFILE_ID);
  expect((await router.request("/members/admin/export?year=2027", { headers })).status).toBe(200);
  expect(exported).toHaveBeenCalledWith(ORG, { year: 2027 });
});

describe("event scope (ADR-132)", () => {
  const EVENT_ID = "44444444-4444-4444-8444-444444444444";
  const OTHER_EVENT_ID = "55555555-5555-4555-8555-555555555555";
  const event = { id: EVENT_ID, name: "Burn 2027", slug: "burn-2027", startDate: "2027-08-25", endDate: null };
  const ambiguous = { status: "event_required", year: 2027, candidates: [event, { ...event, id: OTHER_EVENT_ID }] };
  const post = (body: unknown) =>
    router.request("/members/admin/operation", { method: "POST", headers, body: JSON.stringify(body) });
  /** The resolver the route handed to portal-data, run with `params`. */
  const resolverResult = async (params: { year?: number; eventId?: string }) => {
    await post({ action: "attendance", profileId: OTHER_PROFILE_ID, attendanceResponse: "attending", ...params });
    const resolver = run.mock.calls.at(-1)?.[2] as (p: typeof params) => Promise<unknown>;
    return resolver(params);
  };

  it("resolves an explicit event, a year's single event, and the active year for the operation", async () => {
    resolveScope.mockResolvedValue({ status: "event", event });
    await expect(resolverResult({ eventId: EVENT_ID })).resolves.toEqual({ eventId: EVENT_ID });
    await expect(resolverResult({ year: 2027 })).resolves.toEqual({ eventId: EVENT_ID });
    resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
    await expect(resolverResult({})).resolves.toEqual({ year: 2027 });
    expect(resolveScope).toHaveBeenLastCalledWith({ orgId: ORG, year: 2027, eventId: undefined });
  });

  it("rejects an ambiguous year, a foreign event, and a missing active year from the resolver", async () => {
    resolveScope.mockResolvedValue(ambiguous);
    await expect(resolverResult({ year: 2027 })).rejects.toMatchObject({ code: "EVENT_REQUIRED" });
    resolveScope.mockResolvedValue({ status: "event_not_found", eventId: OTHER_EVENT_ID });
    await expect(resolverResult({ eventId: OTHER_EVENT_ID })).rejects.toMatchObject({ statusCode: 404 });
    activeYear.mockResolvedValue(null);
    await expect(resolverResult({})).rejects.toMatchObject({ statusCode: 400 });
  });

  it("maps a missing participation to 404 PARTICIPATION_NOT_FOUND", async () => {
    const { AdminMemberError } = await import("@playa-os/portal-data/members/admin-member-permissions");
    run.mockRejectedValue(new AdminMemberError("participation_not_found", "Member has no participation in this event"));
    const res = await post({
      action: "attendance",
      profileId: OTHER_PROFILE_ID,
      attendanceResponse: null,
      eventId: EVENT_ID,
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "PARTICIPATION_NOT_FOUND" });
  });

  it("maps a delete that raced a new referral to 409 CONFLICT", async () => {
    const { AdminMemberError } = await import("@playa-os/portal-data/members/admin-member-permissions");
    run.mockRejectedValue(
      new AdminMemberError("conflict", "A member was referred by this profile while it was being deleted; try again"),
    );
    const res = await post({ action: "delete", profileId: OTHER_PROFILE_ID });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "CONFLICT" });
  });

  it("returns the resolved eventId on detail, as MemberProfileDetails promises", async () => {
    resolveScope.mockResolvedValue({ status: "event", event });
    const onEvent = await router.request(`/members/admin/${OTHER_PROFILE_ID}/detail?eventId=${EVENT_ID}`, { headers });
    expect(onEvent.status).toBe(200);
    expect(await onEvent.json()).toMatchObject({ eventId: EVENT_ID });
    resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
    const annual = await router.request(`/members/admin/${OTHER_PROFILE_ID}/detail`, { headers });
    expect(annual.status).toBe(200);
    expect(await annual.json()).toMatchObject({ eventId: null });
  });

  it("reads detail and export for an event, and keeps the year for the annual path", async () => {
    resolveScope.mockResolvedValue({ status: "event", event });
    expect(
      (await router.request(`/members/admin/${OTHER_PROFILE_ID}/detail?eventId=${EVENT_ID}`, { headers })).status,
    ).toBe(200);
    expect(detail).toHaveBeenCalledWith(ORG, OTHER_PROFILE_ID, { year: 2027, eventId: EVENT_ID });
    expect((await router.request(`/members/admin/export?eventId=${EVENT_ID}`, { headers })).status).toBe(200);
    expect(exported).toHaveBeenCalledWith(ORG, { eventId: EVENT_ID });
    resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
    expect((await router.request(`/members/admin/${OTHER_PROFILE_ID}/detail`, { headers })).status).toBe(200);
    expect(detail).toHaveBeenLastCalledWith(ORG, OTHER_PROFILE_ID, { year: 2027 });
  });

  it("answers 409 for an ambiguous year and 404 for a foreign event on detail and export, before reading", async () => {
    resolveScope.mockResolvedValue(ambiguous);
    const detail409 = await router.request(`/members/admin/${OTHER_PROFILE_ID}/detail?year=2027`, { headers });
    expect(detail409.status).toBe(409);
    expect(await detail409.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect((await router.request("/members/admin/export?year=2027", { headers })).status).toBe(409);
    resolveScope.mockResolvedValue({ status: "event_not_found", eventId: OTHER_EVENT_ID });
    expect((await router.request(`/members/admin/export?eventId=${OTHER_EVENT_ID}`, { headers })).status).toBe(404);
    expect(detail).not.toHaveBeenCalled();
    expect(exported).not.toHaveBeenCalled();
  });

  it("resolves an eventId alone by identity, so an undated event needs no year", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    await expect(resolverResult({ eventId: EVENT_ID })).resolves.toEqual({ eventId: EVENT_ID });
    expect((await router.request(`/members/admin/export?eventId=${EVENT_ID}`, { headers })).status).toBe(200);
    expect(exported).toHaveBeenCalledWith(ORG, { eventId: EVENT_ID });
    // Only a request with neither param reads the configured active year.
    expect(activeYear).not.toHaveBeenCalled();
  });

  it("asks for a year on detail for an undated event, since campYear.year is a required number", async () => {
    resolveScope.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    const undated = await router.request(`/members/admin/${OTHER_PROFILE_ID}/detail?eventId=${EVENT_ID}`, { headers });
    expect(undated.status).toBe(400);
    expect(await undated.json()).toMatchObject({
      code: "VALIDATION",
      details: { fields: { year: expect.any(String) } },
    });
    expect(detail).not.toHaveBeenCalled();
    const withYear = await router.request(`/members/admin/${OTHER_PROFILE_ID}/detail?eventId=${EVENT_ID}&year=2027`, {
      headers,
    });
    expect(withYear.status).toBe(200);
    expect(detail).toHaveBeenCalledWith(ORG, OTHER_PROFILE_ID, { year: 2027, eventId: EVENT_ID });
  });

  it("maps a portal ValidationError from the writer to 400 VALIDATION with its fields, not 500", async () => {
    const { ValidationError } = await import("@playa-os/portal-infra/errors");
    run.mockRejectedValue(
      new ValidationError("Arrival date must be on or before departure date", {
        arrivalDate: "Must be on or before the departure date",
      }),
    );
    const res = await post({ action: "profile", profileId: OTHER_PROFILE_ID, campYear: {}, eventId: EVENT_ID });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "VALIDATION",
      error: "Arrival date must be on or before departure date",
      details: { fields: { arrivalDate: "Must be on or before the departure date" } },
    });
  });

  it("documents a plain CONFLICT 409 on the operation alongside EVENT_REQUIRED", async () => {
    const { AdminMemberError } = await import("@playa-os/portal-data/members/admin-member-permissions");
    run.mockRejectedValue(new AdminMemberError("conflict", "Interviewer booking history"));
    const res = await post({ action: "delete", profileId: OTHER_PROFILE_ID });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "CONFLICT" });
    const doc = router.getOpenAPIDocument({ openapi: "3.0.0", info: { title: "t", version: "1" } });
    const documented = JSON.stringify(doc.paths["/members/admin/operation"]?.post?.responses?.["409"]);
    // A union of EVENT_REQUIRED and the plain error envelope, so a CONFLICT body matches the contract.
    expect(documented).toContain("anyOf");
    expect(documented).toContain("EventRequiredError");
    expect(documented).toContain("Conflict; or the year matches more than one event");
  });

  it("answers 400 VALIDATION for a malformed eventId", async () => {
    const res = await router.request("/members/admin/export?eventId=not-a-uuid", { headers });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
  });
});
