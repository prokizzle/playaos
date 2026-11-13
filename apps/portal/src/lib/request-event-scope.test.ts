import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  headers: vi.fn(),
  resolveEventContextSelection: vi.fn(),
  activeYear: vi.fn(),
  legacyYear: vi.fn(),
  resolveYearOnlyEvent: vi.fn(),
  getEventById: vi.fn(),
  eventMatchesYear: vi.fn(),
  planYearEvent: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: db.headers }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("@playa-os/portal-auth", () => ({ resolveEventContextSelection: db.resolveEventContextSelection }));
// The shared ADR-132 rule (portal-data) runs for real against these mocked queries.
vi.mock("@playa-os/db", () => ({
  resolveYearOnlyEvent: db.resolveYearOnlyEvent,
  getEventById: db.getEventById,
  eventMatchesYear: db.eventMatchesYear,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-event-sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/settings/camp-year-event-sync")>()),
  planYearEvent: db.planYearEvent,
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      campYears: { findFirst: db.activeYear },
      legacyCampYearDetails: { findFirst: db.legacyYear },
    },
  },
}));

import {
  YEAR_EVENT_AMBIGUOUS,
  YEAR_EVENT_ARCHIVED,
  YEAR_EVENT_OTHER_YEAR,
} from "@playa-os/portal-data/settings/camp-year-event-sync";
import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors";

import {
  apiEventScopeError,
  eventScopeToken,
  getMemberRequestEventScope,
  getRequestEventScope,
  getYearEventScope,
  type RequestEventScope,
  resolveRenderedEventScope,
  yearHasJoinableEvent,
} from "./request-event-scope";

const actor = { orgId: "org-1", profileId: "profile-1", role: "member" };
const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

function event(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    orgId: "org-1",
    name: id === EVENT_A ? "Burning Man" : "Love Burn",
    slug: id === EVENT_A ? "burning-man" : "love-burn",
    status: "published",
    startDate: "2027-08-22",
    endDate: "2027-09-07",
    ...overrides,
  };
}

function candidate(id: string) {
  const { name, slug, status, startDate, endDate } = event(id);
  return { id, name, slug, status, startDate, endDate };
}

function selectEvent(id: string | undefined, source = "preference") {
  db.headers.mockResolvedValue(
    new Headers(id ? { "x-playaos-event-id": id, "x-playaos-event-context-source": source } : {}),
  );
}

/** Every accessible event resolves to its fixture; ids in `denied` are refused. */
function allowEvents(fixtures: Record<string, ReturnType<typeof event>>, denied: string[] = []) {
  db.resolveEventContextSelection.mockImplementation(async (_actor, selection: { eventId: string }) =>
    denied.includes(selection.eventId) ? undefined : fixtures[selection.eventId],
  );
}

beforeEach(() => {
  for (const mock of Object.values(db)) mock.mockReset();
  db.legacyYear.mockResolvedValue(undefined);
  db.activeYear.mockResolvedValue({ year: 2027, status: "active" });
});

describe("getRequestEventScope", () => {
  it("uses a selected dated event and its start year", async () => {
    selectEvent(EVENT_A);
    allowEvents({ [EVENT_A]: event(EVENT_A) });

    const scope = await getRequestEventScope(actor, "read_member_event");

    expect(scope).toMatchObject({ kind: "event", year: 2027, event: { id: EVENT_A } });
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it("takes an undated event's year from its legacy camp-year mapping", async () => {
    selectEvent(EVENT_A);
    allowEvents({ [EVENT_A]: event(EVENT_A, { startDate: null, endDate: null }) });
    db.legacyYear.mockResolvedValue({ sourceYear: 2025 });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toMatchObject({
      kind: "event",
      year: 2025,
      event: { id: EVENT_A },
    });
  });

  it("asks for a year when the selected event has no date and no mapping", async () => {
    selectEvent(EVENT_A);
    allowEvents({ [EVENT_A]: event(EVENT_A, { startDate: null, endDate: null }) });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "year_required",
      reason: "undated_event",
    });
  });

  it("resolves the configured year's single candidate when nothing is selected", async () => {
    selectEvent(undefined);
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: candidate(EVENT_A) });
    allowEvents({ [EVENT_A]: event(EVENT_A) });

    const scope = await getRequestEventScope(actor, "read_member_event");

    expect(scope).toMatchObject({ kind: "event", year: 2027, event: { id: EVENT_A } });
    expect(db.resolveYearOnlyEvent).toHaveBeenCalledWith("org-1", 2027);
    // The matched event is still checked for this actor and operation.
    expect(db.resolveEventContextSelection).toHaveBeenCalledWith(
      actor,
      { eventId: EVENT_A, source: "url" },
      "read_member_event",
    );
  });

  it("keeps the annual path with the configured active year when the year has no event", async () => {
    selectEvent(undefined);
    db.activeYear.mockResolvedValue({ year: 2024, status: "active" });
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({ kind: "annual", year: 2024 });
    expect(db.resolveYearOnlyEvent).toHaveBeenCalledWith("org-1", 2024);
  });

  it("requires an event, listing both, when two events share the configured year", async () => {
    selectEvent(undefined);
    db.resolveYearOnlyEvent.mockResolvedValue({
      status: "ambiguous",
      candidates: [candidate(EVENT_A), candidate(EVENT_B)],
    });
    allowEvents({ [EVENT_A]: event(EVENT_A), [EVENT_B]: event(EVENT_B) });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "event_required",
      year: 2027,
      candidates: [
        { id: EVENT_A, name: "Burning Man", slug: "burning-man", startDate: "2027-08-22", endDate: "2027-09-07" },
        { id: EVENT_B, name: "Love Burn", slug: "love-burn", startDate: "2027-08-22", endDate: "2027-09-07" },
      ],
    });
  });

  it("lists only candidates the actor can use and still never picks the remaining one", async () => {
    selectEvent(undefined);
    db.resolveYearOnlyEvent.mockResolvedValue({
      status: "ambiguous",
      candidates: [candidate(EVENT_A), candidate(EVENT_B)],
    });
    allowEvents({ [EVENT_A]: event(EVENT_A), [EVENT_B]: event(EVENT_B) }, [EVENT_B]);

    const scope = await getRequestEventScope(actor, "read_member_event");

    expect(scope.kind).toBe("event_required");
    expect(scope.kind === "event_required" && scope.candidates.map((c) => c.id)).toEqual([EVENT_A]);
  });

  it("does not fall back to annual rows when the year's only event is not available to the actor", async () => {
    selectEvent(undefined);
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: candidate(EVENT_A) });
    allowEvents({}, [EVENT_A]);

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "event_required",
      year: 2027,
      candidates: [],
    });
  });

  it("refuses the active year's only event when its camp year is another year (playa-0i3qp.11.2.67)", async () => {
    selectEvent(undefined);
    db.activeYear.mockResolvedValue({ year: 2028, status: "active" });
    // It starts in 2028, so the year-only lookup matches it, but its legacy provenance is 2027.
    db.resolveYearOnlyEvent.mockResolvedValue({
      status: "matched",
      event: { ...candidate(EVENT_A), startDate: "2028-08-20", endDate: "2028-09-05" },
    });
    allowEvents({ [EVENT_A]: event(EVENT_A, { startDate: "2028-08-20", endDate: "2028-09-05" }) });
    db.legacyYear.mockResolvedValue({ sourceYear: 2027 });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "event_required",
      year: 2028,
      candidates: [],
    });
  });

  it("still uses an explicitly selected event whose camp year differs from the active year", async () => {
    selectEvent(EVENT_A, "url");
    db.activeYear.mockResolvedValue({ year: 2028, status: "active" });
    allowEvents({ [EVENT_A]: event(EVENT_A, { startDate: "2028-08-20", endDate: "2028-09-05" }) });
    db.legacyYear.mockResolvedValue({ sourceYear: 2027 });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toMatchObject({
      kind: "event",
      year: 2027,
      event: { id: EVENT_A },
    });
  });

  it("asks for a year when no camp year is configured, without consulting the clock", async () => {
    selectEvent(undefined);
    db.activeYear.mockResolvedValue(undefined);

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "year_required",
      reason: "no_active_year",
    });
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it("asks for a year instead of throwing when the configured camp year is out of range", async () => {
    selectEvent(undefined);
    db.activeYear.mockResolvedValue({ year: 1999, status: "active" });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "year_required",
      reason: "invalid_active_year",
    });
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it("returns event_not_found for a foreign or unknown explicit eventId, without falling back", async () => {
    selectEvent(EVENT_B, "url");
    allowEvents({});

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({ kind: "event_not_found" });
    expect(db.activeYear).not.toHaveBeenCalled();
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it("with ignoreSelection, resolves the configured year even over a usable remembered event", async () => {
    selectEvent(EVENT_A, "preference");
    allowEvents({ [EVENT_A]: event(EVENT_A) });
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(getRequestEventScope(actor, "read_member_event", { ignoreSelection: true })).resolves.toEqual({
      kind: "annual",
      year: 2027,
    });
    expect(db.headers).not.toHaveBeenCalled();
  });

  it("ignores an unusable remembered preference and resolves the configured year", async () => {
    selectEvent(EVENT_B, "preference");
    allowEvents({}, [EVENT_B]);
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({ kind: "annual", year: 2027 });
  });

  describe("with fake timers in another year", () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date("2031-06-15T12:00:00Z"));
    });
    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
    });

    it("never changes the resolved scope", async () => {
      selectEvent(undefined);
      db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });
      await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({ kind: "annual", year: 2027 });
      expect(db.resolveYearOnlyEvent).toHaveBeenCalledWith("org-1", 2027);

      selectEvent(EVENT_A);
      allowEvents({ [EVENT_A]: event(EVENT_A) });
      await expect(getRequestEventScope(actor, "read_member_event")).resolves.toMatchObject({
        kind: "event",
        year: 2027,
      });

      selectEvent(undefined);
      db.activeYear.mockResolvedValue(undefined);
      await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({
        kind: "year_required",
        reason: "no_active_year",
      });
    });
  });
});

describe("year selection (playa-0i3qp.11.124)", () => {
  function selectYear(year: number, source: "url" | "preference" = "url") {
    db.headers.mockResolvedValue(
      new Headers({ "x-playaos-selected-year": String(year), "x-playaos-event-context-source": source }),
    );
  }

  it("resolves a link for the configured year with no event as annual", async () => {
    selectYear(2027);
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(getMemberRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "annual",
      year: 2027,
    });
  });

  it("resolves a link for the configured year with one event as that event", async () => {
    selectYear(2027);
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: candidate(EVENT_A) });
    allowEvents({ [EVENT_A]: event(EVENT_A) });

    await expect(getMemberRequestEventScope(actor, "read_member_event")).resolves.toMatchObject({
      kind: "event",
      year: 2027,
      event: { id: EVENT_A },
    });
  });

  it("asks for a choice when the configured year has several events", async () => {
    selectYear(2027);
    db.resolveYearOnlyEvent.mockResolvedValue({
      status: "ambiguous",
      candidates: [candidate(EVENT_A), candidate(EVENT_B)],
    });
    allowEvents({ [EVENT_A]: event(EVENT_A), [EVENT_B]: event(EVENT_B) });

    const scope = await getMemberRequestEventScope(actor, "read_member_event");

    expect(scope.kind).toBe("event_required");
  });

  it("reports a link for another year as year_not_current, reading nothing under it", async () => {
    selectYear(2026);

    await expect(getMemberRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "year_not_current",
      year: 2026,
      configuredYear: 2027,
    });
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it("gives other callers the configured year for a link to another year", async () => {
    selectYear(2026);
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(getRequestEventScope(actor, "read_member_event")).resolves.toEqual({ kind: "annual", year: 2027 });
    expect(db.resolveYearOnlyEvent).toHaveBeenCalledWith("org-1", 2027);
  });

  it("reads a remembered year that is no longer current as no selection", async () => {
    selectYear(2026, "preference");
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(getMemberRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "annual",
      year: 2027,
    });
  });

  it("asks for a year when a year link arrives and no camp year is configured", async () => {
    selectYear(2026);
    db.activeYear.mockResolvedValue(undefined);

    await expect(getMemberRequestEventScope(actor, "read_member_event")).resolves.toEqual({
      kind: "year_required",
      reason: "no_active_year",
    });
  });

  it("still refuses a rendered annual token for a year that is not the configured one", async () => {
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(resolveRenderedEventScope(actor, "annual:2026", "read_member_event")).rejects.toThrow(ForbiddenError);
  });
});

describe("getYearEventScope (a named year, e.g. planning)", () => {
  const PLANNING = 2028;
  const adopt = (eventId: string) => db.planYearEvent.mockResolvedValue({ link: "adopted", eventId, blocker: null });

  it("checks the event the lifecycle will link, not the navigation's selected event", async () => {
    selectEvent(EVENT_A, "url");
    adopt(EVENT_B);
    allowEvents({
      [EVENT_A]: event(EVENT_A, { startDate: "2028-05-01", endDate: "2028-05-03" }),
      [EVENT_B]: event(EVENT_B, { startDate: "2028-08-20", endDate: "2028-09-05" }),
    });

    const scope = await getYearEventScope(actor, "manage", PLANNING);

    expect(scope).toMatchObject({ kind: "event", year: PLANNING, event: { id: EVENT_B } });
    expect(db.planYearEvent).toHaveBeenCalledWith(expect.anything(), "org-1", PLANNING);
    expect(db.resolveEventContextSelection).toHaveBeenCalledTimes(1);
    expect(db.resolveEventContextSelection).toHaveBeenCalledWith(actor, { eventId: EVENT_B, source: "url" }, "manage");
    expect(db.activeYear).not.toHaveBeenCalled();
  });

  it("reads the annual rows when the year has no event yet (activation mints one)", async () => {
    db.planYearEvent.mockResolvedValue({ link: "mint", eventId: null, blocker: null });

    await expect(getYearEventScope(actor, "manage", PLANNING)).resolves.toEqual({ kind: "annual", year: PLANNING });
    expect(db.resolveEventContextSelection).not.toHaveBeenCalled();
  });

  it("reports the lifecycle's blocker instead of substituting an event", async () => {
    db.planYearEvent.mockResolvedValue({ link: "ambiguous", eventId: null, blocker: YEAR_EVENT_AMBIGUOUS });

    await expect(getYearEventScope(actor, "manage", PLANNING)).resolves.toEqual({
      kind: "year_event_unresolved",
      year: PLANNING,
      blocker: YEAR_EVENT_AMBIGUOUS,
    });
  });

  it("refuses a target event whose camp year is another year, even when it starts in this one", async () => {
    adopt(EVENT_B);
    allowEvents({ [EVENT_B]: event(EVENT_B, { startDate: "2028-08-20", endDate: "2028-09-05" }) });
    db.legacyYear.mockResolvedValue({ sourceYear: 2027 });

    await expect(getYearEventScope(actor, "manage", PLANNING)).resolves.toEqual({
      kind: "year_event_unresolved",
      year: PLANNING,
      blocker: YEAR_EVENT_OTHER_YEAR,
    });
  });

  it("reports an archived mapped target as unresolved instead of offering activation", async () => {
    adopt(EVENT_B);
    allowEvents({ [EVENT_B]: event(EVENT_B, { status: "archived", startDate: "2028-08-20", endDate: "2028-09-05" }) });

    await expect(getYearEventScope(actor, "manage", PLANNING)).resolves.toEqual({
      kind: "year_event_unresolved",
      year: PLANNING,
      blocker: YEAR_EVENT_ARCHIVED,
    });
  });

  it("requires a choice, disclosing nothing, when the actor cannot use the target event", async () => {
    adopt(EVENT_B);
    allowEvents({}, [EVENT_B]);

    await expect(getYearEventScope(actor, "manage", PLANNING)).resolves.toEqual({
      kind: "event_required",
      year: PLANNING,
      candidates: [],
    });
  });
});

describe("eventScopeToken / resolveRenderedEventScope", () => {
  it("encodes an event as its id and the annual path as annual:<year>", () => {
    const scope = { kind: "event", event: event(EVENT_A), year: 2027 } as Extract<RequestEventScope, { kind: "event" }>;
    expect(eventScopeToken(scope)).toBe(EVENT_A);
    expect(eventScopeToken({ kind: "annual", year: 2024 })).toBe("annual:2024");
  });

  it("re-authorizes the rendered event B even when the cookie now says A", async () => {
    selectEvent(EVENT_A);
    allowEvents({ [EVENT_A]: event(EVENT_A), [EVENT_B]: event(EVENT_B, { startDate: "2027-02-12" }) });

    const scope = await resolveRenderedEventScope(actor, EVENT_B, "mutate_own");

    expect(scope).toMatchObject({ kind: "event", year: 2027, event: { id: EVENT_B } });
    expect(db.headers).not.toHaveBeenCalled();
    expect(db.resolveEventContextSelection).toHaveBeenCalledWith(
      actor,
      { eventId: EVENT_B, source: "url" },
      "mutate_own",
    );
  });

  it("refuses a rendered event the actor can no longer use instead of swapping in the preference", async () => {
    selectEvent(EVENT_A);
    allowEvents({ [EVENT_A]: event(EVENT_A) }, [EVENT_B]);

    await expect(resolveRenderedEventScope(actor, EVENT_B, "mutate_own")).rejects.toThrow("Event is not available");
  });

  it("applies the caller's event policy to the rendered event", async () => {
    allowEvents({ [EVENT_B]: event(EVENT_B, { status: "archived" }) });

    await expect(
      resolveRenderedEventScope(actor, EVENT_B, "read_own", { allowEvent: (e) => e.status === "published" }),
    ).rejects.toThrow("Event is not available");
  });

  it("accepts an annual token only while that year still has no event", async () => {
    db.activeYear.mockResolvedValue({ year: 2024, status: "active" });
    db.resolveYearOnlyEvent.mockResolvedValueOnce({ status: "missing" });
    await expect(resolveRenderedEventScope(actor, "annual:2024", "mutate_own")).resolves.toEqual({
      kind: "annual",
      year: 2024,
    });

    db.activeYear.mockResolvedValue({ year: 2027, status: "active" });

    db.resolveYearOnlyEvent.mockResolvedValueOnce({ status: "matched", event: candidate(EVENT_A) });
    await expect(resolveRenderedEventScope(actor, "annual:2027", "mutate_own")).rejects.toThrow(
      "Choose an event for this year",
    );
  });

  it("refuses an annual token for a year other than the configured active year, even with no event", async () => {
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(resolveRenderedEventScope(actor, "annual:2019", "mutate_own")).rejects.toThrow(
      "Event scope is no longer current",
    );
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it("refuses an annual token when no camp year is configured", async () => {
    db.activeYear.mockResolvedValue(undefined);

    await expect(resolveRenderedEventScope(actor, "annual:2027", "mutate_own")).rejects.toThrow(
      "Event scope is no longer current",
    );
  });

  it.each([undefined, "", "annual:", "annual:1999", "annual:20x4", 42])("refuses malformed token %s", async (token) => {
    await expect(resolveRenderedEventScope(actor, token, "mutate_own")).rejects.toThrow(/event scope/i);
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });
});

describe("resolveRenderedEventScope access (archived events are read-only, ADR-132)", () => {
  const admin = { ...actor, role: "admin" };

  it.each([
    ["by default", {}],
    ["with access write", { access: "write" as const }],
  ])("refuses an archived event the actor can use as EventReadOnlyError %s", async (_label, options) => {
    allowEvents({ [EVENT_B]: event(EVENT_B, { status: "archived" }) });

    const error = await resolveRenderedEventScope(admin, EVENT_B, "manage", options).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(EventReadOnlyError);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect((error as EventReadOnlyError).code).toBe("EVENT_READ_ONLY");
    // Refused before the year lookup: nothing about the archived event is resolved further.
    expect(db.legacyYear).not.toHaveBeenCalled();
  });

  it("returns an archived event's scope with access read", async () => {
    allowEvents({ [EVENT_B]: event(EVENT_B, { status: "archived" }) });

    await expect(resolveRenderedEventScope(admin, EVENT_B, "manage", { access: "read" })).resolves.toMatchObject({
      kind: "event",
      year: 2027,
      event: { id: EVENT_B, status: "archived" },
    });
  });

  it.each(["published", "draft"])("still writes a %s event", async (status) => {
    allowEvents({ [EVENT_B]: event(EVENT_B, { status }) });

    await expect(resolveRenderedEventScope(admin, EVENT_B, "manage")).resolves.toMatchObject({
      kind: "event",
      event: { id: EVENT_B, status },
    });
  });

  it("keeps an archived event the actor cannot use as not available, not read-only", async () => {
    allowEvents({}, [EVENT_B]);

    const error = await resolveRenderedEventScope(admin, EVENT_B, "manage").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error).not.toBeInstanceOf(EventReadOnlyError);
    expect((error as Error).message).toBe("Event is not available");
  });

  it.each([{}, { access: "write" as const }, { access: "read" as const }])(
    "leaves the annual path unaffected (%o)",
    async (options) => {
      db.activeYear.mockResolvedValue({ year: 2024, status: "active" });
      db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

      await expect(resolveRenderedEventScope(admin, "annual:2024", "manage", options)).resolves.toEqual({
        kind: "annual",
        year: 2024,
      });
    },
  );
});

describe("apiEventScopeError", () => {
  it("returns 409 EVENT_REQUIRED with every candidate", async () => {
    const candidates = [
      { id: EVENT_A, name: "Burning Man", slug: "burning-man", startDate: "2027-08-22", endDate: "2027-09-07" },
      { id: EVENT_B, name: "Love Burn", slug: "love-burn", startDate: "2027-02-12", endDate: "2027-02-15" },
    ];
    const response = apiEventScopeError({ kind: "event_required", year: 2027, candidates });

    expect(response?.status).toBe(409);
    await expect(response?.json()).resolves.toEqual({
      error: expect.any(String),
      code: "EVENT_REQUIRED",
      details: { year: 2027, candidates },
    });
  });

  it("does not tell the client to specify eventId when no candidate is available", async () => {
    const response = apiEventScopeError({ kind: "event_required", year: 2027, candidates: [] });

    expect(response?.status).toBe(409);
    const body = await response?.json();
    expect(body).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027, candidates: [] } });
    expect(body.error).not.toContain("specify eventId");
  });

  it("returns 400 with an actionable message when the configured camp year is out of range", async () => {
    const response = apiEventScopeError({ kind: "year_required", reason: "invalid_active_year" });

    expect(response?.status).toBe(400);
    await expect(response?.json()).resolves.toMatchObject({
      code: "VALIDATION",
      error: expect.stringContaining("outside the supported range"),
      details: { reason: "invalid_active_year" },
    });
  });

  it("returns 400 asking for eventId when no camp year is configured", async () => {
    const response = apiEventScopeError({ kind: "year_required", reason: "no_active_year" });

    expect(response?.status).toBe(400);
    await expect(response?.json()).resolves.toMatchObject({
      code: "VALIDATION",
      error: expect.stringContaining("Specify eventId"),
      details: { reason: "no_active_year" },
    });
  });

  it("returns 400 that does not suggest retrying with eventId when the selected event is undated", async () => {
    const response = apiEventScopeError({ kind: "year_required", reason: "undated_event" });

    expect(response?.status).toBe(400);
    const body = await response?.json();
    expect(body).toMatchObject({ code: "VALIDATION", details: { reason: "undated_event" } });
    expect(body.error).not.toContain("Specify eventId");
  });

  it("returns a JSON 404 NOT_FOUND for an unknown or foreign eventId", async () => {
    const response = apiEventScopeError({ kind: "event_not_found" });

    expect(response?.status).toBe(404);
    expect(response?.headers.get("content-type")).toContain("application/json");
    await expect(response?.json()).resolves.toEqual({ error: "Event not found", code: "NOT_FOUND" });
  });

  it("maps a foreign ?eventId= on an /api request to the JSON 404", async () => {
    selectEvent(EVENT_B, "url");
    allowEvents({});

    const response = apiEventScopeError(await getRequestEventScope(actor, "read_member_event"));

    expect(response?.status).toBe(404);
    await expect(response?.json()).resolves.toMatchObject({ code: "NOT_FOUND" });
  });

  it("lets event and annual scopes through", () => {
    expect(apiEventScopeError({ kind: "annual", year: 2024 })).toBeNull();
    expect(
      apiEventScopeError({ kind: "event", event: event(EVENT_A), year: 2027 } as Extract<
        RequestEventScope,
        { kind: "event" }
      >),
    ).toBeNull();
  });
});

// Whether a member with no event in the configured year gets the "not signed up" notice
// (playa-0i3qp.11.124). Only a published event whose comparison year is the year counts.
describe("yearHasJoinableEvent", () => {
  function yearCandidates(...fixtures: ReturnType<typeof candidate>[]) {
    db.resolveYearOnlyEvent.mockResolvedValue(
      fixtures.length === 1 ? { status: "matched", event: fixtures[0] } : { status: "ambiguous", candidates: fixtures },
    );
  }

  it("is true for the year's single published event", async () => {
    yearCandidates(candidate(EVENT_A));

    await expect(yearHasJoinableEvent("org-1", 2027)).resolves.toBe(true);
    expect(db.resolveYearOnlyEvent).toHaveBeenCalledWith("org-1", 2027);
  });

  it.each(["draft", "archived"])("is false when the year's only event is %s", async (status) => {
    yearCandidates({ ...candidate(EVENT_A), status });

    await expect(yearHasJoinableEvent("org-1", 2027)).resolves.toBe(false);
  });

  it("is false when the event's legacy camp year is another year", async () => {
    yearCandidates(candidate(EVENT_A));
    db.legacyYear.mockResolvedValue({ sourceYear: 2026 });

    await expect(yearHasJoinableEvent("org-1", 2027)).resolves.toBe(false);
  });

  it("is true when one of several events is published in the year", async () => {
    yearCandidates({ ...candidate(EVENT_A), status: "draft" }, candidate(EVENT_B));

    await expect(yearHasJoinableEvent("org-1", 2027)).resolves.toBe(true);
  });

  it("is false for a year with no event", async () => {
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(yearHasJoinableEvent("org-1", 2027)).resolves.toBe(false);
  });
});
