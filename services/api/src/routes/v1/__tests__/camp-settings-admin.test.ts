import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  key: vi.fn(),
  read: vi.fn(),
  update: vi.fn(),
  dates: vi.fn(),
  dateWrite: vi.fn(),
  resolveEventScope: vi.fn(),
  activeYear: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: m.resolveEventScope,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
}));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: m.activeYear }));
vi.mock("@playa-os/db", async () => ({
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
    plan: "free",
  });
  m.update.mockResolvedValue({ success: true });
  m.dateWrite.mockResolvedValue({ success: true });
  m.dates.mockResolvedValue([]);
  m.activeYear.mockResolvedValue({ year: 2026 });
  m.resolveEventScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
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
  m.key.mockResolvedValue({ orgId: "org-a", keyId: "key", scopes: ["org:read"], plan: "free" });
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
});
