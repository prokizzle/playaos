import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  // Rows returned by the `dbAdmin.select(...).from(...).where(...).orderBy(...)` chain.
  const rows: { value: unknown[] } = { value: [] };
  return {
    select: vi.fn(() => ({ from: () => ({ where: () => ({ orderBy: () => Promise.resolve(rows.value) }) }) })),
    __rows: rows,
  };
});
const resolveCampKeyMock = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({ commitments: {} }));
vi.mock("@playa-os/portal-infra/embed/camp-key", () => ({
  resolveCampKey: (...args: unknown[]) => resolveCampKeyMock(...args),
}));

// The scope: the configured camp year, resolved as the application submit resolves it.
const scopeMock = vi.hoisted(() => ({ configuredCampYear: vi.fn(), resolveApplicationScope: vi.fn() }));
vi.mock("../../../lib/event-scope", () => ({ configuredCampYear: scopeMock.configuredCampYear }));
vi.mock("@playa-os/portal-data/applications/application-scope", () => ({
  resolveApplicationScope: scopeMock.resolveApplicationScope,
  restrictApplicationScopeForApplicant: (resolution: unknown) => resolution,
}));
const definitionScopeMock = vi.hoisted(() => vi.fn(() => "definition-scope"));
vi.mock("@playa-os/portal-data/dues/definition-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/dues/definition-scope")>()),
  definitionScope: definitionScopeMock,
}));

import { embedCommitments } from "../commitments";

function req(headers?: Record<string, string>, query = "") {
  return embedCommitments.request(`/${query}`, headers ? { headers } : undefined);
}

// A year the server clock is not in: an org planning ahead (playa-0i3qp.11.3.20).
const CONFIGURED_YEAR = new Date().getFullYear() + 3;

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.__rows.value = [];
  scopeMock.configuredCampYear.mockResolvedValue(CONFIGURED_YEAR);
  scopeMock.resolveApplicationScope.mockResolvedValue({
    status: "resolved",
    year: CONFIGURED_YEAR,
    eventId: null,
    eventStatus: null,
  });
});

describe("GET /api/embed/v1/commitments", () => {
  it("returns 400 when the X-Camp-Key header is missing", async () => {
    const res = await req();
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("missing_camp_key");
  });

  it("returns 401 for an invalid camp key", async () => {
    resolveCampKeyMock.mockResolvedValue(null);
    const res = await req({ "x-camp-key": "pk_live_bad" });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("invalid_camp_key");
  });

  it("returns active commitment definitions for the configured camp year", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    dbMock.__rows.value = [
      {
        id: "c1",
        name: "shifts",
        displayName: "Shifts",
        description: "How many",
        dataType: "integer",
        minValue: 1,
        maxValue: 5,
      },
      {
        id: "c2",
        name: "early",
        displayName: "Early arrival",
        description: null,
        dataType: "boolean",
        minValue: null,
        maxValue: null,
      },
    ];

    const res = await req({ "x-camp-key": "pk_live_ok" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.commitments).toHaveLength(2);
    expect(body.commitments[0]).toMatchObject({ id: "c1", dataType: "integer", minValue: 1, maxValue: 5 });
    expect(body.commitments[1]).toMatchObject({ id: "c2", dataType: "boolean" });
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
    expect(scopeMock.resolveApplicationScope).toHaveBeenCalledWith("org-1", {
      year: CONFIGURED_YEAR,
      eventId: undefined,
    });
    expect(definitionScopeMock).toHaveBeenCalledWith({}, { year: CONFIGURED_YEAR, eventId: null });
  });

  it("reads an event's definitions, the event-owned one winning a name", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    const eventId = "11111111-1111-4111-8111-111111111111";
    scopeMock.resolveApplicationScope.mockResolvedValue({
      status: "resolved",
      year: CONFIGURED_YEAR,
      eventId,
      eventStatus: "published",
    });
    dbMock.__rows.value = [
      { id: "org", eventId: null, name: "shifts", displayName: "Shifts" },
      { id: "own", eventId, name: "shifts", displayName: "Shifts" },
      { id: "other", eventId: null, name: "early", displayName: "Early" },
    ];

    const res = await req({ "x-camp-key": "pk_live_ok" }, `?event_id=${eventId}`);
    expect(res.status).toBe(200);
    expect(scopeMock.resolveApplicationScope).toHaveBeenCalledWith("org-1", { year: CONFIGURED_YEAR, eventId });
    expect(definitionScopeMock).toHaveBeenCalledWith({}, { year: CONFIGURED_YEAR, eventId });
    expect((await res.json()).commitments).toEqual([
      { id: "own", name: "shifts", displayName: "Shifts" },
      { id: "other", name: "early", displayName: "Early" },
    ]);
  });

  it("is 503 with no configured camp year, and never falls back to the clock", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    scopeMock.configuredCampYear.mockResolvedValue(null);
    const res = await req({ "x-camp-key": "pk_live_ok" });
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("camp_year_unavailable");
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("is 409 EVENT_REQUIRED when the configured year has several published events", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    scopeMock.resolveApplicationScope.mockResolvedValue({
      status: "event_required",
      year: CONFIGURED_YEAR,
      candidates: [{ id: "e1", name: "Main", slug: "main", startDate: null, endDate: null, status: "published" }],
    });
    const res = await req({ "x-camp-key": "pk_live_ok" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: CONFIGURED_YEAR } });
  });

  it("is 400 for an event_id that is not a UUID", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    const res = await req({ "x-camp-key": "pk_live_ok" }, "?event_id=nope");
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("invalid_event_id");
  });

  it("is 400 for an empty event_id, not the year's default scope", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    const res = await req({ "x-camp-key": "pk_live_ok" }, "?event_id=");
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("invalid_event_id");
  });

  it("returns an empty array when the org has no active commitments", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    dbMock.__rows.value = [];

    const res = await req({ "x-camp-key": "pk_live_ok" });
    expect(res.status).toBe(200);
    expect(dbMock.select).toHaveBeenCalled();
    expect((await res.json()).commitments).toEqual([]);
  });
});
