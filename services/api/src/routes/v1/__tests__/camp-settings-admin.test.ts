import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  key: vi.fn(),
  read: vi.fn(),
  update: vi.fn(),
  dates: vi.fn(),
  dateWrite: vi.fn(),
  resolveEventScope: vi.fn(),
  activeYear: vi.fn(),
  finance: vi.fn(),
  writable: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({ assertEventWritable: m.writable }));
vi.mock("@playa-os/portal-data/payments/admin", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/payments/admin")),
  requireFinanceProfile: m.finance,
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: m.resolveEventScope,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));
vi.mock("@playa-os/db", async () => ({
  ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
  validateApiKey: m.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/settings/admin", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/settings/admin")),
  getAdminCampSettings: m.read,
  updateAdminCampSettings: m.update,
}));
vi.mock("@playa-os/portal-data/settings/important-dates-admin", async () => ({
  ...(await vi.importActual<object>("@playa-os/portal-data/settings/important-dates-admin")),
  listAdminImportantDates: m.dates,
  updateAdminImportantDates: m.dateWrite,
}));
const { campSettingsAdminRouter } = await import("../camp-settings-admin");
const { importantDatesAdminRouter } = await import("../important-dates-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asInactiveAdmin, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
campSettingsAdminRouter.onError(errorHandler);
importantDatesAdminRouter.onError(errorHandler);
const headers = { Authorization: "Bearer pk_live_test", ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  m.key.mockResolvedValue({
    orgId: "org-a",
    keyId: "key",
    scopes: ["org:read", "members:write", "dues:write", "emails:write", "documents:write"],
  });
  m.update.mockResolvedValue({ success: true });
  m.dateWrite.mockResolvedValue({ success: true });
  m.dates.mockResolvedValue([]);
  m.activeYear.mockResolvedValue({ year: 2026 });
  m.resolveEventScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  m.finance.mockResolvedValue(undefined);
  m.writable.mockReset().mockResolvedValue(undefined);
});
it.each([asMember, asInactiveAdmin])("rejects nonadmin/inactive settings read", async (actor) => {
  actor();
  expect((await campSettingsAdminRouter.request("/admin/camp-settings", { headers })).status).toBe(403);
  expect(m.read).not.toHaveBeenCalled();
});
it("rejects reminder and contract updates by ordinary admin", async () => {
  const res = await campSettingsAdminRouter.request("/admin/camp-settings", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "reminder", type: "payment", enabled: true }),
  });
  expect(res.status).toBe(403);
  expect(m.update).not.toHaveBeenCalled();
});
it("writes a partial slot-limit map using verified org and actor", async () => {
  const payload = { action: "slot_limits", limits: { rv: 3 } };
  const res = await campSettingsAdminRouter.request("/admin/camp-settings", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  expect(res.status).toBe(200);
  expect(m.update).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, payload, undefined);
});
it("rejects a negative fee and unknown settings keys", async () => {
  const res = await campSettingsAdminRouter.request("/admin/camp-settings", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "slot_limits", limits: { unknown: 3 } }),
  });
  expect(res.status).toBe(400);
  expect(m.update).not.toHaveBeenCalled();
});
it("requires write scope for dates", async () => {
  m.key.mockResolvedValue({ orgId: "org-a", keyId: "key", scopes: ["org:read"] });
  expect(
    (
      await importantDatesAdminRouter.request("/admin/important-dates", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "delete", id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" }),
      })
    ).status,
  ).toBe(403);
  expect(m.dateWrite).not.toHaveBeenCalled();
});
it("rejects backward date ranges", async () => {
  expect(
    (
      await importantDatesAdminRouter.request("/admin/important-dates", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create",
          input: {
            title: "Event",
            description: "",
            date: "2030-08-30",
            endDate: "2030-08-25",
            category: "event",
            notifyDaysBefore: [],
          },
        }),
      })
    ).status,
  ).toBe(400);
  expect(m.dateWrite).not.toHaveBeenCalled();
});

it.each([
  [
    "update",
    {
      action: "update",
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      input: {
        title: "Gate",
        description: "",
        date: "2027-03-02",
        endDate: null,
        category: "event",
        notifyDaysBefore: [],
      },
    },
  ],
  ["delete", { action: "delete", id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" }],
])(
  "answers 403 EVENT_READ_ONLY when the %s's date belongs to an archived event (playa-0i3qp.11.2.35)",
  async (_n, body) => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    m.dateWrite.mockRejectedValueOnce(new EventReadOnlyError("66666666-6666-4666-8666-666666666666"));
    const res = await importantDatesAdminRouter.request("/admin/important-dates", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("EVENT_READ_ONLY");
  },
);

describe("admin important dates with an event scope (ADR-132)", () => {
  const EVENT = "66666666-6666-4666-8666-666666666666";
  const event = { id: EVENT, name: "Regional", slug: "regional", startDate: "2027-03-01", endDate: null };
  const list = (query = "") => importantDatesAdminRouter.request(`/admin/important-dates${query}`, { headers });
  const create = (extra: Record<string, unknown>) =>
    importantDatesAdminRouter.request("/admin/important-dates", {
      method: "POST",
      headers,
      body: JSON.stringify({
        action: "create",
        input: {
          title: "Gate",
          description: "",
          date: "2027-03-02",
          endDate: null,
          category: "event",
          notifyDaysBefore: [],
        },
        ...extra,
      }),
    });

  it("lists only an explicit event's dates", async () => {
    m.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    expect((await list(`?eventId=${EVENT}`)).status).toBe(200);
    expect(m.dates).toHaveBeenCalledWith("org-a", { year: 2027, eventId: EVENT });
  });

  it("keeps an unambiguous year-only read on the annual path", async () => {
    expect((await list("?year=2025")).status).toBe(200);
    expect(m.dates).toHaveBeenCalledWith("org-a", { year: 2025 });
  });

  it("resolves an unscoped read through the active camp year, never the clock", async () => {
    expect((await list()).status).toBe(200);
    expect(m.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-a", year: 2026, eventId: undefined });
    m.activeYear.mockResolvedValue(null);
    expect((await list()).status).toBe(409);
  });

  it("returns 409 EVENT_REQUIRED when the year matches several events", async () => {
    m.resolveEventScope.mockResolvedValueOnce({ status: "event_required", year: 2027, candidates: [event] });
    const res = await list("?year=2027");
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    expect(m.dates).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization on read and create", async () => {
    m.resolveEventScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT });
    expect((await list(`?eventId=${EVENT}`)).status).toBe(404);
    expect((await create({ eventId: EVENT })).status).toBe(404);
    expect(m.dateWrite).not.toHaveBeenCalled();
  });

  it("answers a malformed eventId on create with the standard VALIDATION envelope", async () => {
    const res = await create({ eventId: "nope" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("VALIDATION");
    expect(m.dateWrite).not.toHaveBeenCalled();
  });

  it("attaches a created date to an owned event", async () => {
    m.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    expect((await create({ eventId: EVENT })).status).toBe(200);
    expect(m.dateWrite).toHaveBeenCalledWith("org-a", expect.objectContaining({ action: "create", eventId: EVENT }));
  });

  it("refuses a date for an archived event with 403 EVENT_READ_ONLY", async () => {
    // Arrange
    m.resolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...event, status: "archived" } });

    // Act
    const res = await create({ eventId: EVENT });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT } });
    expect(m.dateWrite).not.toHaveBeenCalled();
  });

  it("still creates a date for a published event", async () => {
    // Arrange
    m.resolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...event, status: "published" } });

    // Act
    const res = await create({ eventId: EVENT });

    // Assert
    expect(res.status).toBe(200);
    expect(m.dateWrite).toHaveBeenCalledWith("org-a", expect.objectContaining({ action: "create", eventId: EVENT }));
  });

  it("attaches a date sent without eventId to its year's event (playa-0i3qp.11.19)", async () => {
    // Arrange
    m.resolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...event, status: "published" } });

    // Act
    const res = await create({});

    // Assert: the date's year resolves like a year-only request, never the clock.
    expect(res.status).toBe(200);
    expect(m.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-a", year: 2027, eventId: undefined });
    expect(m.dateWrite).toHaveBeenCalledWith("org-a", expect.objectContaining({ action: "create", eventId: EVENT }));
  });

  it("keeps a date sent without eventId annual when its year has no event", async () => {
    const res = await create({});

    expect(res.status).toBe(200);
    expect(m.dateWrite).toHaveBeenCalledWith("org-a", expect.not.objectContaining({ eventId: expect.anything() }));
  });

  it("refuses a date sent without eventId in a year with several events (409 EVENT_REQUIRED)", async () => {
    // Arrange
    const other = { ...event, id: "99999999-9999-4999-8999-999999999999", status: "published" };
    m.resolveEventScope.mockResolvedValueOnce({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, status: "published" }, other],
    });

    // Act
    const res = await create({});

    // Assert
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    expect(m.dateWrite).not.toHaveBeenCalled();
  });
});

describe("fee tier edits on an archived event (ADR-128/132)", () => {
  const EVENT = "77777777-7777-4777-8777-777777777777";
  const TIER = "88888888-8888-4888-8888-888888888888";
  const event = { id: EVENT, name: "Burn 2027", slug: "burn-2027", startDate: "2027-08-29", endDate: null };
  const feeTier = { action: "fee_tier", id: TIER, displayName: "RV 30A", amount: 250, eventId: EVENT };
  const post = (body: unknown) =>
    campSettingsAdminRouter.request("/admin/camp-settings", { method: "POST", headers, body: JSON.stringify(body) });

  it("refuses a fee tier edit on an archived event with 403 EVENT_READ_ONLY, before any write", async () => {
    // Arrange
    m.resolveEventScope.mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });

    // Act
    const res = await post(feeTier);

    // Assert: the write-access scope refuses it; the writer checks again in its transaction.
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT } });
    expect(m.update).not.toHaveBeenCalled();
  });

  it("refuses a year whose events are all archived with 403, not 409 (playa-0i3qp.11.2.42)", async () => {
    // Arrange
    const other = { ...event, id: "99999999-9999-4999-8999-999999999999", status: "archived" };
    m.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, status: "archived" }, other],
    });

    // Act
    const { eventId: _eventId, ...rest } = feeTier;
    const res = await post({ ...rest, year: 2027 });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(m.update).not.toHaveBeenCalled();
  });

  it("lists only writable events in the 409 for a year that mixes archived and writable ones", async () => {
    // Arrange
    const writableA = { ...event, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "published" };
    const writableB = { ...event, id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "draft" };
    m.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, status: "archived" }, writableA, writableB],
    });

    // Act
    const { eventId: _eventId, ...rest } = feeTier;
    const res = await post({ ...rest, year: 2027 });

    // Assert
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string; details: { candidates: { id: string }[] } };
    expect(body.code).toBe("EVENT_REQUIRED");
    expect(body.details.candidates.map((c) => c.id)).toEqual([writableA.id, writableB.id]);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("saves a fee tier edit on a published event", async () => {
    // Arrange
    m.resolveEventScope.mockResolvedValue({ status: "event", event: { ...event, status: "published" } });

    // Act
    const res = await post(feeTier);

    // Assert
    expect(res.status).toBe(200);
    expect(m.update).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, feeTier, { year: 2027, eventId: EVENT });
  });

  it("passes an annual fee tier edit through the check with no event", async () => {
    // Arrange
    const annual = { action: "fee_tier", id: TIER, displayName: "RV 30A", amount: 250, year: 2026 };

    // Act
    const res = await post(annual);

    // Assert
    expect(res.status).toBe(200);
    expect(m.update).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, annual, { year: 2026 });
  });
});
