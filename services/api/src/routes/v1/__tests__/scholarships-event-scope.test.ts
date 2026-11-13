import { beforeEach, describe, expect, it, vi } from "vitest";

import * as fixtures from "./hidden-event-fixtures";

/**
 * Scholarship scope on /api/v1 (ADR-132, playa-0i3qp.11.4.11). The shared resolver's outcome is
 * stubbed at `resolveEventScope`; the route's mapping (event / annual / 409 / 400 / 404) is real.
 */
const m = vi.hoisted(() => ({
  validate: vi.fn(),
  getById: vi.fn(),
  list: vi.fn(),
  requireFinance: vi.fn(),
  providerCreate: vi.fn(),
  plainCreate: vi.fn(),
  stats: vi.fn(),
  page: vi.fn(),
  resolveScope: vi.fn(),
  activeYear: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: m.validate,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  getScholarshipById: m.getById,
  listScholarships: m.list,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolveScope,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));
vi.mock("@playa-os/portal-data/payments/admin", () => ({ requireFinanceProfile: m.requireFinance }));
vi.mock("@playa-os/portal-data/payments/admin-pages", () => ({ getAdminScholarshipsPage: m.page }));
vi.mock("@playa-os/portal-data/scholarships/provider-write", () => ({
  createProviderScholarship: m.providerCreate,
  updateProviderScholarshipStatus: vi.fn(),
  deleteProviderScholarship: vi.fn(),
}));
vi.mock("@playa-os/portal-data/scholarships/admin-read", () => ({
  readScholarshipProviderState: vi.fn(),
  getScholarshipStats: m.stats,
  refreshScholarshipProviderState: vi.fn(),
}));
vi.mock("@playa-os/portal-data/scholarships/write", () => ({
  createScholarship: m.plainCreate,
  updateScholarshipStatus: vi.fn(),
  deleteScholarship: vi.fn(),
}));

const { scholarshipsRouter } = await import("../scholarships");
const { scholarshipsAdminRouter } = await import("../scholarships-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { ForbiddenError } = await import("@playa-os/portal-infra/errors");
const { asAdmin, asMember, MEMBER_HEADER } = await import("./member-token-helpers");
scholarshipsRouter.onError(errorHandler);
scholarshipsAdminRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_EVENT_ID = "66666666-6666-4666-8666-666666666666";
const ID = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-444444444444";
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
const event = {
  id: EVENT_ID,
  name: "Burn 2030",
  slug: "burn-2030",
  status: "published",
  startDate: "2030-08-25",
  endDate: "2030-09-02",
};
const regional = {
  id: OTHER_EVENT_ID,
  name: "Regional 2030",
  slug: "regional-2030",
  status: "published",
  startDate: "2030-05-10",
  endDate: "2030-05-12",
};
const stats = { totalAssigned: 1, totalUsed: 0, totalExpired: 0, totalAmount: 50, usedAmount: 0 };
const row = {
  id: ID,
  orgId: ORG,
  userId: USER,
  eventId: EVENT_ID,
  year: null,
  promoCode: "CAMP50",
  discountAmount: "50.00",
  reason: null,
  status: "assigned",
  usedAt: null,
  discountCodeId: "55555555-5555-4555-8555-555555555555",
};

const get = (router: typeof scholarshipsRouter, path: string) => router.request(path, { headers });
const create = (body: Record<string, unknown>) =>
  scholarshipsRouter.request("/scholarships", { method: "POST", headers, body: JSON.stringify(body) });

/** Year-only resolution: `candidates` events start in the year (0 = annual, 1 = matched, 2+ = ambiguous). */
function yearHas(...candidates: (typeof event)[]) {
  m.resolveScope.mockImplementation(async ({ year, eventId }: { year?: number; eventId?: string }) => {
    if (eventId) return { status: "event", event };
    if (candidates.length === 0) return { status: "annual", year };
    if (candidates.length === 1) return { status: "event", event: candidates[0] };
    return { status: "event_required", year, candidates };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.validate.mockResolvedValue({
    orgId: ORG,
    keyId: "key",
    scopes: ["scholarships:read", "scholarships:write"],
    plan: "free",
  });
  m.requireFinance.mockResolvedValue(undefined);
  m.activeYear.mockReset();
  m.activeYear.mockResolvedValue({ year: 2030 });
  m.resolveScope.mockReset();
  yearHas();
  m.stats.mockResolvedValue(stats);
  m.page.mockResolvedValue({
    year: 2030,
    eventId: null,
    scholarships: [],
    availableMembers: [],
    usersWithSucceededPayment: [],
    paymentLookupErrorMessage: null,
    discountsApplied: [],
    stats,
  });
  m.list.mockResolvedValue([]);
  m.getById.mockResolvedValue(row);
  m.plainCreate.mockResolvedValue({ ok: true, value: { id: ID } });
  m.providerCreate.mockResolvedValue({ ...row, eventId: null, year: 2030 });
});

describe.each([
  ["stats", "/scholarships/stats", m.stats],
  ["admin page", "/scholarships/admin-page", m.page],
])("GET scholarship %s with a year (ADR-132)", (_name, path, read) => {
  it("reads the event's rows when the year has exactly one candidate event", async () => {
    yearHas(event);
    const res = await get(scholarshipsAdminRouter, `${path}?year=2030`);
    expect(res.status).toBe(200);
    expect(read).toHaveBeenCalledWith(ORG, { year: 2030, eventId: EVENT_ID });
  });

  it("returns 409 EVENT_REQUIRED listing both candidates when the year has two events", async () => {
    yearHas(event, regional);
    const res = await get(scholarshipsAdminRouter, `${path}?year=2030`);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.year).toBe(2030);
    expect(body.details.candidates.map((c: { id: string }) => c.id)).toEqual([EVENT_ID, OTHER_EVENT_ID]);
    expect(read).not.toHaveBeenCalled();
  });

  it("reads the annual rows when the year has no event", async () => {
    const res = await get(scholarshipsAdminRouter, `${path}?year=2030`);
    expect(res.status).toBe(200);
    expect(read).toHaveBeenCalledWith(ORG, { year: 2030 });
  });

  it("returns 400 when year disagrees with eventId", async () => {
    m.resolveScope.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_ID, year: 2029 });
    const res = await get(scholarshipsAdminRouter, `${path}?year=2029&eventId=${EVENT_ID}`);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("VALIDATION");
    expect(read).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the key's organization", async () => {
    m.resolveScope.mockResolvedValue({ status: "event_not_found", eventId: OTHER_EVENT_ID });
    const res = await get(scholarshipsAdminRouter, `${path}?eventId=${OTHER_EVENT_ID}`);
    expect(res.status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it("uses the configured active camp year, never the calendar, when no scope is sent", async () => {
    const res = await get(scholarshipsAdminRouter, path);
    expect(res.status).toBe(200);
    expect(m.activeYear).toHaveBeenCalledWith(ORG);
    expect(m.resolveScope).toHaveBeenCalledWith({ orgId: ORG, year: 2030, eventId: undefined });
    expect(read).toHaveBeenCalledWith(ORG, { year: 2030 });
  });

  it("returns 400 when no scope is sent and no camp year is configured", async () => {
    m.activeYear.mockResolvedValue(null);
    expect((await get(scholarshipsAdminRouter, path)).status).toBe(400);
    expect(read).not.toHaveBeenCalled();
  });

  it("checks finance access before resolving any event", async () => {
    m.requireFinance.mockRejectedValue(new ForbiddenError("Finance role required"));
    expect((await get(scholarshipsAdminRouter, `${path}?year=2030`)).status).toBe(403);
    expect(m.resolveScope).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId and an out-of-range year with the standard 400 envelope", async () => {
    for (const query of ["eventId=not-a-uuid", "year=1999"]) {
      const res = await get(scholarshipsAdminRouter, `${path}?${query}`);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("VALIDATION");
    }
    expect(m.resolveScope).not.toHaveBeenCalled();
  });
});

describe("POST /scholarships scope (ADR-132)", () => {
  const body = { userId: USER, promoCode: "CAMP50", discountAmount: 50 };

  it("writes event_id, not year, for a year-only create on a single-event year", async () => {
    yearHas(event);
    const res = await create({ ...body, year: 2030 });
    expect(res.status).toBe(201);
    expect(m.plainCreate).toHaveBeenCalledWith({
      db: expect.anything(),
      orgId: ORG,
      scope: { kind: "event", eventId: EVENT_ID },
      data: body,
    });
    expect(await res.json()).toMatchObject({ eventId: EVENT_ID, year: null });
  });

  it("writes the annual year when the year has no event", async () => {
    const res = await create({ ...body, year: 2030 });
    expect(res.status).toBe(201);
    expect(m.plainCreate).toHaveBeenCalledWith(expect.objectContaining({ scope: { kind: "annual", year: 2030 } }));
  });

  it("returns 409 EVENT_REQUIRED and writes nothing when the year has two events", async () => {
    yearHas(event, regional);
    const res = await create({ ...body, year: 2030 });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(m.plainCreate).not.toHaveBeenCalled();
  });

  it("accepts year and eventId together when they agree, and returns 400 when they do not", async () => {
    expect((await create({ ...body, year: 2030, eventId: EVENT_ID })).status).toBe(201);
    expect(m.plainCreate).toHaveBeenCalledWith(
      expect.objectContaining({ scope: { kind: "event", eventId: EVENT_ID } }),
    );
    m.plainCreate.mockClear();
    m.resolveScope.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_ID, year: 2029 });
    expect((await create({ ...body, year: 2029, eventId: EVENT_ID })).status).toBe(400);
    expect(m.plainCreate).not.toHaveBeenCalled();
  });

  it("returns 404 for a foreign eventId", async () => {
    m.resolveScope.mockResolvedValue({ status: "event_not_found", eventId: OTHER_EVENT_ID });
    expect((await create({ ...body, eventId: OTHER_EVENT_ID })).status).toBe(404);
    expect(m.plainCreate).not.toHaveBeenCalled();
  });

  it("uses the configured active camp year when neither is sent, and 400 when none is configured", async () => {
    expect((await create(body)).status).toBe(201);
    expect(m.resolveScope).toHaveBeenCalledWith({ orgId: ORG, year: 2030, eventId: undefined });
    m.plainCreate.mockClear();
    m.activeYear.mockResolvedValue(null);
    expect((await create(body)).status).toBe(400);
    expect(m.plainCreate).not.toHaveBeenCalled();
  });

  it("passes the resolved annual year to a provider-managed create", async () => {
    const res = await create({ ...body, providerManaged: true, year: 2030 });
    expect(res.status).toBe(201);
    expect(m.providerCreate).toHaveBeenCalledWith(ORG, { year: 2030 }, body);
  });

  // The wafflecamp consumer sends providerManaged with a year-only (or no-scope) body on every create.
  it("creates a provider-managed event scholarship when the year maps to one event", async () => {
    yearHas(event);
    m.providerCreate.mockResolvedValue(row);
    const res = await create({ ...body, providerManaged: true, year: 2030 });
    expect(res.status).toBe(201);
    expect(m.providerCreate).toHaveBeenCalledWith(ORG, { year: 2030, eventId: EVENT_ID }, body);
    expect(await res.json()).toMatchObject({ eventId: EVENT_ID, year: null });
    expect(m.plainCreate).not.toHaveBeenCalled();
  });

  it("resolves a no-scope provider-managed create through the configured camp year", async () => {
    yearHas(event);
    expect((await create({ ...body, providerManaged: true })).status).toBe(201);
    expect(m.resolveScope).toHaveBeenCalledWith({ orgId: ORG, year: 2030, eventId: undefined });
    expect(m.providerCreate).toHaveBeenCalledWith(ORG, { year: 2030, eventId: EVENT_ID }, body);
  });

  it("uses the event's start year for a provider-managed create sent with eventId only", async () => {
    expect((await create({ ...body, providerManaged: true, eventId: EVENT_ID })).status).toBe(201);
    expect(m.providerCreate).toHaveBeenCalledWith(ORG, { year: 2030, eventId: EVENT_ID }, body);
  });

  it("returns 409 EVENT_REQUIRED for a provider-managed create on an ambiguous year, without writing", async () => {
    yearHas(event, regional);
    const res = await create({ ...body, providerManaged: true, year: 2030 });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(m.providerCreate).not.toHaveBeenCalled();
  });
});

describe("GET /scholarships scope (ADR-132)", () => {
  it("stays organization-wide with no scope", async () => {
    expect((await get(scholarshipsRouter, "/scholarships")).status).toBe(200);
    expect(m.resolveScope).not.toHaveBeenCalled();
    expect(m.list).toHaveBeenCalledWith(ORG, expect.not.objectContaining({ year: expect.anything() }));
  });

  it("lists the event's rows for a single-event year and the annual rows otherwise", async () => {
    yearHas(event);
    expect((await get(scholarshipsRouter, "/scholarships?year=2030")).status).toBe(200);
    expect(m.list).toHaveBeenLastCalledWith(ORG, expect.objectContaining({ eventId: EVENT_ID }));
    expect(m.list.mock.lastCall?.[1]).not.toHaveProperty("year");
    expect(m.list.mock.lastCall?.[1]).not.toHaveProperty("annualOnly");
    yearHas();
    expect((await get(scholarshipsRouter, "/scholarships?year=2030")).status).toBe(200);
    expect(m.list).toHaveBeenLastCalledWith(ORG, expect.objectContaining({ year: 2030, annualOnly: true }));
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year", async () => {
    yearHas(event, regional);
    const res = await get(scholarshipsRouter, "/scholarships?year=2030");
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("EVENT_REQUIRED");
    expect(m.list).not.toHaveBeenCalled();
  });

  it("answers 401 without a member token before resolving the scope, so no candidates leak", async () => {
    yearHas(event, regional);
    const res = await scholarshipsRouter.request("/scholarships?year=2030", {
      headers: { Authorization: "Bearer pk_live_test" },
    });
    expect(res.status).toBe(401);
    expect(m.resolveScope).not.toHaveBeenCalled();
  });
});

describe("GET /scholarships hides draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  const draft = { ...event, status: "draft" };

  it("answers a member's draft event like an unknown id", async () => {
    asMember();
    m.resolveScope.mockResolvedValue({ status: "event", event: draft });
    expect((await get(scholarshipsRouter, `/scholarships?eventId=${EVENT_ID}`)).status).toBe(404);
    expect(m.list).not.toHaveBeenCalled();
  });

  it("still lists a draft event's rows for an active admin", async () => {
    m.resolveScope.mockResolvedValue({ status: "event", event: draft });
    expect((await get(scholarshipsRouter, `/scholarships?eventId=${EVENT_ID}`)).status).toBe(200);
    expect(m.list).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: EVENT_ID }));
  });
});

describe("GET /scholarships hides draft events from non-admins (ADR-128, playa-0i3qp.11.127)", () => {
  it("leaves a member's draft-event rows out of the all-years list, in the query", async () => {
    m.list.mockResolvedValue([]);
    await scholarshipsRouter.request("/scholarships", { headers: { ...headers, ...asMember() } });
    expect(m.list).toHaveBeenCalledWith(ORG, expect.objectContaining({ hideDraftEvents: true }));
  });

  it("keeps draft rows for an active admin", async () => {
    m.list.mockResolvedValue([]);
    await get(scholarshipsRouter, "/scholarships");
    expect(m.list).toHaveBeenCalledWith(ORG, expect.objectContaining({ hideDraftEvents: false }));
  });

  it("answers a hidden draft, an unknown id, a mismatched year and an undated draft with one 404", async () => {
    m.resolveScope.mockImplementation(fixtures.resolveHiddenEventFixture);
    const member = asMember();
    const responses: Array<readonly [Response, string]> = [];
    for (const [, params, sent] of fixtures.HIDDEN_EVENT_CASES) {
      const res = await scholarshipsRouter.request(`/scholarships?${fixtures.caseQuery(params)}`, {
        headers: { ...headers, ...member },
      });
      responses.push([res, sent]);
    }
    await fixtures.expectSameHiddenEvent404(responses);
    expect(m.list).not.toHaveBeenCalled();
  });
});
