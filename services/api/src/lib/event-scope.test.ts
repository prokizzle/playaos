import { beforeEach, describe, expect, it, vi } from "vitest";

const portalData = vi.hoisted(() => ({
  resolveEventScope: vi.fn(),
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => portalData);

import { EventRequiredError, NotFoundError, ValidationError } from "./errors";
import {
  EventRequiredErrorSchema,
  eventScopeBody,
  eventScopeQuery,
  resolveRequestEventScope,
  resolveRequiredYearedEventScope,
} from "./event-scope";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const main = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: "2027-08-29", endDate: null };

describe("resolveRequestEventScope (ADR-132)", () => {
  beforeEach(() => portalData.resolveEventScope.mockReset());

  it("returns the event scope with only contract fields", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: main });

    await expect(resolveRequestEventScope("org-1", { eventId: EVENT_ID })).resolves.toEqual({
      kind: "event",
      event: { id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29" },
    });
    expect(portalData.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: undefined, eventId: EVENT_ID });
  });

  it("keeps a year with no event on the annual path", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "annual", year: 2026 });

    await expect(resolveRequestEventScope("org-1", { year: 2026 })).resolves.toEqual({ kind: "annual", year: 2026 });
  });

  it("throws 409 EVENT_REQUIRED with the candidates for an ambiguous year", async () => {
    const regional = { ...main, id: "22222222-2222-4222-8222-222222222222", status: "draft" };
    portalData.resolveEventScope.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [regional, main],
    });

    const error = await resolveRequestEventScope("org-1", { year: 2027 }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(EventRequiredError);
    expect(error).toMatchObject({ statusCode: 409, code: "EVENT_REQUIRED" });
    const details = (error as EventRequiredError).extra;
    expect(details).toEqual({
      year: 2027,
      candidates: [
        { id: regional.id, name: "Main", slug: "main", startDate: "2027-08-29", endDate: null },
        { id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29", endDate: null },
      ],
    });
    expect(
      EventRequiredErrorSchema.safeParse({ error: (error as Error).message, code: "EVENT_REQUIRED", details }).success,
    ).toBe(true);
  });

  it("rejects non-date candidate dates in the 409 schema", () => {
    const details = {
      year: 2027,
      candidates: [{ id: EVENT_ID, name: "Main", slug: "main", startDate: "not-a-date", endDate: "2027-13-01" }],
    };
    expect(EventRequiredErrorSchema.safeParse({ error: "x", code: "EVENT_REQUIRED", details }).success).toBe(false);
    const valid = {
      year: 2027,
      candidates: [{ id: EVENT_ID, name: "Main", slug: "main", startDate: "2027-08-29", endDate: null }],
    };
    expect(EventRequiredErrorSchema.safeParse({ error: "x", code: "EVENT_REQUIRED", details: valid }).success).toBe(
      true,
    );
  });

  it("maps unknown events to 404 and missing or contradictory scope to 400", async () => {
    portalData.resolveEventScope.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT_ID });
    await expect(resolveRequestEventScope("org-1", { eventId: EVENT_ID })).rejects.toBeInstanceOf(NotFoundError);

    portalData.resolveEventScope.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT_ID, year: 2026 });
    await expect(resolveRequestEventScope("org-1", { eventId: EVENT_ID, year: 2026 })).rejects.toBeInstanceOf(
      ValidationError,
    );

    portalData.resolveEventScope.mockResolvedValueOnce({ status: "invalid_year", year: 99999 });
    await expect(resolveRequestEventScope("org-1", { year: 99999 })).rejects.toBeInstanceOf(ValidationError);

    portalData.resolveEventScope.mockResolvedValueOnce({ status: "scope_required" });
    await expect(resolveRequestEventScope("org-1", {})).rejects.toBeInstanceOf(ValidationError);
  });

  it("parses query strings into a year and a uuid eventId", () => {
    expect(eventScopeQuery.year.parse("2027")).toBe(2027);
    expect(eventScopeQuery.eventId.parse(EVENT_ID)).toBe(EVENT_ID);
    expect(eventScopeQuery.eventId.safeParse("not-a-uuid").success).toBe(false);
    expect(eventScopeQuery.year.safeParse("99999").success).toBe(false);
    expect(eventScopeQuery.year.safeParse("1999").success).toBe(false);
    expect(eventScopeBody.year.safeParse(2101).success).toBe(false);
  });
});

describe("resolveRequiredYearedEventScope (ADR-132)", () => {
  beforeEach(() => portalData.resolveEventScope.mockReset());

  it("rejects a request with neither year nor eventId without resolving a default year", async () => {
    await expect(resolveRequiredYearedEventScope("org-1", {})).rejects.toBeInstanceOf(ValidationError);
    expect(portalData.resolveEventScope).not.toHaveBeenCalled();
  });

  it("resolves an explicit event with its start year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: main });
    await expect(resolveRequiredYearedEventScope("org-1", { eventId: EVENT_ID })).resolves.toMatchObject({
      kind: "event",
      year: 2027,
      event: { id: EVENT_ID },
    });
  });

  it("keeps a year with no event on the annual path", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "annual", year: 2026 });
    await expect(resolveRequiredYearedEventScope("org-1", { year: 2026 })).resolves.toEqual({
      kind: "annual",
      year: 2026,
    });
  });
});
