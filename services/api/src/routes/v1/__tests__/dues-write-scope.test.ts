/**
 * POST /dues and its embed admin twin (ADR-132, option a): the record is an org-wide payment root,
 * so a sent `eventId`/`year` only checks that `duesCollectionId` belongs to that event or year. The
 * writer runs that check under its locks, so the routes pass the scope to `createDuesRecord`.
 *
 * A new record is a charge, not reconciliation (playa-0i3qp.11.2.46): a sent archived event is
 * refused by the write scope, and an archived collection's event by the writer. PATCH takes no scope:
 * the writer refuses only billing edits on an archived event under its locks (playa-0i3qp.11.2.47), so
 * the routes pass the patch through and map the refusal.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  key: vi.fn(),
  profile: vi.fn(),
  resolve: vi.fn(),
  activeYear: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  embedAuth: vi.fn(),
  writable: vi.fn(),
}));
// A PATCH route never consults the archived-event check itself (the writer does, under its locks);
// the archive tests below arm it to refuse, so a call from a PATCH route would fail them.
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: m.writable }));

vi.mock("@playa-os/db", async () => ({
  ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  getProfileById: m.profile,
  getDuesStatus: vi.fn(),
  listDuesSummary: vi.fn(),
  listDuesTypePayors: vi.fn(),
  listEventDuesPayments: vi.fn(),
  listEventMemberDuesStatus: vi.fn(),
  listMemberDuesStatus: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: m.resolve,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/payments/event-dues-status", () => ({ listEventDuesStatus: vi.fn() }));
vi.mock("@playa-os/portal-data/dues/admin", () => ({
  createDuesRecord: m.create,
  updateDuesRecord: m.update,
}));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({ authenticateEmbedAdminRequest: m.embedAuth }));

const { duesRouter } = await import("../dues");
const { embedAdminDues } = await import("../../embed/admin/dues");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, MEMBER_HEADER } = await import("./member-token-helpers");
const { ConflictError, EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
const MISSING_DUES_COLLECTION = "Dues collection reference is missing; repair it before changing billing";
const REFUND_THROUGH_REFUND_ACTION =
  "A dues edit cannot mark a payment refunded; use the refund or link_refund action (POST /api/v1/admin/payments/operations), which records refunded_at and the refunded dues lines";
const { ContractError } = await import("@playa-os/portal-data/contracts");
duesRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "55555555-5555-4555-8555-555555555555";
const COLLECTION_ID = "66666666-6666-4666-8666-666666666666";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_EVENT_ID = "33333333-3333-4333-8333-333333333333";
const event = { id: EVENT_ID, name: "Burn 2030", slug: "burn-2030", startDate: "2030-08-25", endDate: null };
const base = { userId: USER_ID, amount: 100, duesCollectionId: COLLECTION_ID };
const PAYMENT_ID = "77777777-7777-4777-8777-777777777777";

const v1 = (body: unknown) =>
  duesRouter.request("/dues", {
    method: "POST",
    headers: { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const embed = (body: unknown) =>
  embedAdminDues.request("/", {
    method: "POST",
    headers: { authorization: "Bearer t", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.key.mockResolvedValue({ orgId: ORG_ID, keyId: "key", scopes: ["dues:read", "dues:write"] });
  m.profile.mockResolvedValue({ id: USER_ID });
  m.activeYear.mockResolvedValue({ year: 2030 });
  m.resolve.mockReset();
  m.resolve.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  m.create.mockReset().mockResolvedValue({ ok: true, paymentId: "pay-1" });
  m.embedAuth.mockResolvedValue({ orgId: ORG_ID, profileId: "admin-1", role: "admin", error: null });
  m.update.mockResolvedValue({ paymentId: PAYMENT_ID });
  m.writable.mockReset().mockResolvedValue(undefined);
});

/** v1 reads `eventId`; embed reads `eventId` (what `admin.dues.create` sends) and legacy `event_id`. */
const surfaces = [
  { name: "POST /api/v1/dues", send: v1, eventKey: "eventId" },
  { name: "POST /api/embed/v1/admin/dues (eventId)", send: embed, eventKey: "eventId" },
  { name: "POST /api/embed/v1/admin/dues (event_id)", send: embed, eventKey: "event_id" },
];

describe.each(surfaces)("$name scope (ADR-132)", ({ send, eventKey }) => {
  it("creates without resolving a scope when none is sent", async () => {
    const res = await send(base);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ paymentId: "pay-1" });
    expect(m.resolve).not.toHaveBeenCalled();
    expect(m.create).toHaveBeenCalledWith(
      {},
      ORG_ID,
      expect.objectContaining({ duesCollectionId: COLLECTION_ID }),
      undefined,
    );
  });

  it("checks the collection against an explicit event", async () => {
    m.resolve.mockResolvedValue({ status: "event", event });
    expect((await send({ ...base, [eventKey]: EVENT_ID })).status).toBe(201);
    expect(m.create).toHaveBeenCalledWith({}, ORG_ID, expect.anything(), { year: 2030, eventId: EVENT_ID });
  });

  it("accepts an undated event by id alone, labelled with the active camp year", async () => {
    m.resolve.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    expect((await send({ ...base, [eventKey]: EVENT_ID })).status).toBe(201);
    expect(m.create).toHaveBeenCalledWith({}, ORG_ID, expect.anything(), { year: 2030, eventId: EVENT_ID });
  });

  it("answers 400 for an undated event when no camp year is configured", async () => {
    m.resolve.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    m.activeYear.mockResolvedValue(null);
    expect((await send({ ...base, [eventKey]: EVENT_ID })).status).toBe(400);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("checks the collection against a year's single event when only the year is sent", async () => {
    m.resolve.mockResolvedValue({ status: "event", event });
    expect((await send({ ...base, year: 2030 })).status).toBe(201);
    expect(m.create).toHaveBeenCalledWith({}, ORG_ID, expect.anything(), { year: 2030, eventId: EVENT_ID });
  });

  it("rejects a collection outside the requested scope with 400 and creates nothing", async () => {
    m.create.mockResolvedValue({ ok: false, reason: "out_of_scope" });
    expect((await send({ ...base, year: 2029 })).status).toBe(400);
  });

  it("answers 404 for a collection outside the organization", async () => {
    m.create.mockResolvedValue({ ok: false, reason: "collection_not_found" });
    expect((await send(base)).status).toBe(404);
  });

  it("answers 409 for a year with several events", async () => {
    m.resolve.mockResolvedValue({
      status: "event_required",
      year: 2030,
      candidates: [event, { ...event, id: OTHER_EVENT_ID }],
    });
    const res = await send({ ...base, year: 2030 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ details: { year: 2030 } });
    expect(m.create).not.toHaveBeenCalled();
  });

  it("answers 404 for another org's event and 400 for a year that disagrees with it", async () => {
    m.resolve.mockResolvedValueOnce({ status: "event_not_found", eventId: OTHER_EVENT_ID });
    expect((await send({ ...base, [eventKey]: OTHER_EVENT_ID })).status).toBe(404);
    m.resolve.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT_ID, year: 2029 });
    expect((await send({ ...base, [eventKey]: EVENT_ID, year: 2029 })).status).toBe(400);
    expect(m.create).not.toHaveBeenCalled();
  });
});

/** An archived event: the scope resolves it (reconciliation reads it) and the row check refuses. */
function archive() {
  m.resolve.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });
  m.writable.mockRejectedValue(new EventReadOnlyError(EVENT_ID));
}

/** v1 answers `EVENT_READ_ONLY` through the error handler; embed spells it `event_read_only`. */
const readOnlySurfaces = [
  { ...surfaces[0], code: "EVENT_READ_ONLY" },
  { ...surfaces[1], code: "event_read_only" },
  { ...surfaces[2], code: "event_read_only" },
];

describe.each(readOnlySurfaces)("$name on an archived event (playa-0i3qp.11.2.46)", ({ send, eventKey, code }) => {
  it("refuses a sent archived event with 403 before the writer runs", async () => {
    // Arrange
    archive();

    // Act
    const res = await send({ ...base, [eventKey]: EVENT_ID });

    // Assert: a new charge is not reconciliation (ADR-132).
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code, details: { eventId: EVENT_ID } });
    expect(m.create).not.toHaveBeenCalled();
  });

  it("answers 403 when the writer refuses the collection's archived event", async () => {
    // Arrange: no scope sent, so only the writer's in-transaction check sees the archive.
    m.create.mockRejectedValue(new EventReadOnlyError(EVENT_ID));

    // Act
    const res = await send(base);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code, details: { eventId: EVENT_ID } });
  });

  it("answers 404 when the member is gone under the lock", async () => {
    m.create.mockResolvedValue({ ok: false, reason: "member_not_found" });

    expect((await send(base)).status).toBe(404);
  });
});

describe("dues updates on an archived event (ADR-132, playa-0i3qp.11.2.47)", () => {
  const patchSurfaces = [
    {
      name: "PATCH /api/v1/dues/{id}",
      code: "EVENT_READ_ONLY",
      send: (body: unknown) =>
        duesRouter.request(`/dues/${PAYMENT_ID}`, {
          method: "PATCH",
          headers: { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    },
    {
      name: "PATCH /api/embed/v1/admin/dues/{id}",
      code: "event_read_only",
      send: (body: unknown) =>
        embedAdminDues.request(`/${PAYMENT_ID}`, {
          method: "PATCH",
          headers: { authorization: "Bearer t", "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    },
  ] as const;

  it.each(patchSurfaces)("$name passes a reconciliation edit to the writer", async ({ send }) => {
    // Arrange
    archive();
    const patch = { paymentStatus: "succeeded", paymentMethod: "venmo" };

    // Act
    const res = await send(patch);

    // Assert: the route takes no scope; the writer decides under its locks.
    expect(res.status).toBe(200);
    expect(m.writable).not.toHaveBeenCalled();
    expect(m.update).toHaveBeenCalledWith({}, ORG_ID, PAYMENT_ID, patch);
  });

  it.each(patchSurfaces)("$name answers 403 when the writer refuses a billing edit", async ({ send, code }) => {
    // Arrange
    m.update.mockRejectedValue(new EventReadOnlyError(EVENT_ID));

    // Act
    const res = await send({ amount: 150 });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code, details: { eventId: EVENT_ID } });
  });

  it.each(patchSurfaces)("$name answers 400 for an invalid status", async ({ send }) => {
    m.update.mockRejectedValue(new ContractError("Invalid payment status: waived", "precondition"));

    expect((await send({ paymentStatus: "waived" })).status).toBe(400);
  });

  // playa-0i3qp.11.2.53: the writer refuses a move to refunded; both routes answer 400 validation.
  it.each([
    { name: "PATCH /api/v1/dues/{id}", code: "VALIDATION", surface: patchSurfaces[0] },
    { name: "PATCH /api/embed/v1/admin/dues/{id}", code: "validation", surface: patchSurfaces[1] },
  ])("$name answers 400 $code, naming the refund action, for a move to refunded", async ({ code, surface }) => {
    m.update.mockRejectedValue(new ContractError(REFUND_THROUGH_REFUND_ACTION, "precondition"));

    const res = await surface.send({ paymentStatus: "refunded" });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code, error: expect.stringContaining(REFUND_THROUGH_REFUND_ACTION) });
  });

  it.each(patchSurfaces)("$name answers 409 when the record's collection reference is missing", async ({ send }) => {
    m.update.mockRejectedValue(new ConflictError(MISSING_DUES_COLLECTION));

    const res = await send({ amount: 150 });

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: MISSING_DUES_COLLECTION });
  });
});

describe("embed event spellings", () => {
  it("rejects eventId and event_id that disagree", async () => {
    const res = await embed({ ...base, eventId: EVENT_ID, event_id: OTHER_EVENT_ID });
    expect(res.status).toBe(400);
    expect(m.resolve).not.toHaveBeenCalled();
  });
});

describe("embed error codes", () => {
  it("uses the embed error vocabulary for scope failures", async () => {
    m.resolve.mockResolvedValueOnce({ status: "event_required", year: 2030, candidates: [event, event] });
    expect(await (await embed({ ...base, year: 2030 })).json()).toMatchObject({ code: "event_required" });
    m.create.mockResolvedValueOnce({ ok: false, reason: "out_of_scope" });
    expect(await (await embed({ ...base, year: 2029 })).json()).toMatchObject({ code: "validation" });
  });
});
