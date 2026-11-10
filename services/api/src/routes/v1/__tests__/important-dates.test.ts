import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listImportantDatesMock = vi.fn();
const resolveEventScopeMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listImportantDates: listImportantDatesMock,
  };
});

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
}));

const { importantDatesRouter } = await import("../important-dates");
const { errorHandler } = await import("../../../middleware/error-handler");

importantDatesRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-4222-8222-222222222222",
    scopes: ["org:read"],
    plan: "free",
  });
});

describe("GET /important-dates (PLA-1268)", () => {
  it("lists dates on org:read and passes the year filter", async () => {
    listImportantDatesMock.mockResolvedValueOnce([
      {
        id: "d1",
        title: "Build week",
        description: null,
        date: "2026-08-24",
        endDate: "2026-08-30",
        category: "event",
        year: 2026,
      },
    ]);

    const res = await importantDatesRouter.request("/important-dates?year=2026", { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ title: string }>;
    expect(body).toHaveLength(1);
    expect(body[0].title).toBe("Build week");
    expect(listImportantDatesMock).toHaveBeenCalledWith(ORG, { kind: "annual", year: 2026 });
  });

  it("keeps the documented organization-wide read when neither param is sent", async () => {
    listImportantDatesMock.mockResolvedValueOnce([]);
    await importantDatesRouter.request("/important-dates", { headers: AUTH_HEADER });
    // No scope resolution, no active-year default: every visible date (unchanged by playa-0i3qp.11.19).
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(listImportantDatesMock).toHaveBeenCalledWith(ORG, undefined);
  });

  it("returns 403 when the key lacks org:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await importantDatesRouter.request("/important-dates", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listImportantDatesMock).not.toHaveBeenCalled();
  });
});

describe("GET /important-dates with an event scope (ADR-132)", () => {
  const EVENT = "44444444-4444-4444-8444-444444444444";
  const event = { id: EVENT, name: "Regional", slug: "regional", startDate: "2026-03-01", endDate: null };

  it("reads an explicit event through the shared scope rule, not its start year (playa-0i3qp.11.19)", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listImportantDatesMock.mockResolvedValueOnce([]);
    const res = await importantDatesRouter.request(`/important-dates?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listImportantDatesMock).toHaveBeenCalledWith(ORG, { kind: "event", eventId: EVENT });
  });

  it("reads an undated event through the same scope rule", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event: { ...event, startDate: null } });
    listImportantDatesMock.mockResolvedValueOnce([]);
    await importantDatesRouter.request(`/important-dates?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(listImportantDatesMock).toHaveBeenCalledWith(ORG, { kind: "event", eventId: EVENT });
  });

  it("resolves an unambiguous year to its event", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event", event });
    listImportantDatesMock.mockResolvedValueOnce([]);
    await importantDatesRouter.request("/important-dates?year=2026", { headers: AUTH_HEADER });
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG, year: 2026, eventId: undefined });
    expect(listImportantDatesMock).toHaveBeenCalledWith(ORG, { kind: "event", eventId: EVENT });
  });

  it("returns 409 EVENT_REQUIRED for a year with several events", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event_required", year: 2026, candidates: [event] });
    const res = await importantDatesRouter.request("/important-dates?year=2026", { headers: AUTH_HEADER });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    expect(listImportantDatesMock).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization", async () => {
    resolveEventScopeMock.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT });
    const res = await importantDatesRouter.request(`/important-dates?eventId=${EVENT}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
    expect(listImportantDatesMock).not.toHaveBeenCalled();
  });
});
