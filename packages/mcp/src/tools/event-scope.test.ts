import { beforeEach, describe, expect, it, vi } from "vitest";

const mockResolveEventScope = vi.fn();
const mockGetEventCampYear = vi.fn();
const mockGetActiveYear = vi.fn();

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...args: unknown[]) => mockResolveEventScope(...args),
  getEventCampYear: (...args: unknown[]) => mockGetEventCampYear(...args),
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => mockGetActiveYear(...args),
}));

import { safeHandler } from "../tool-helpers";
import {
  ALL_ARCHIVED_YEAR,
  AMBIGUOUS_YEAR,
  ANNUAL_YEAR,
  ARCHIVED_EVENT,
  ARCHIVED_YEAR,
  EVENT,
  FOREIGN_EVENT_ID,
  MATCHED_YEAR,
  MIXED_ARCHIVED_YEAR,
  mockEventCampYear,
  mockEventScope,
  SECOND_EVENT,
  scopeError,
} from "./__fixtures__/event-scope";
import {
  describeScope,
  EVENT_READ_ONLY_MESSAGE,
  EventScopeError,
  eventScopeInput,
  resolveOptionalToolEventScope,
  resolveToolEventScope,
  resolveYearedToolEventScope,
  shelterToolScope,
  tryResolveToolEventScope,
  yearKeyedScopeInput,
} from "./event-scope";

beforeEach(() => {
  mockResolveEventScope.mockReset().mockImplementation(mockEventScope);
  mockGetEventCampYear.mockReset().mockImplementation(mockEventCampYear);
  mockGetActiveYear.mockReset().mockResolvedValue(null);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("eventScopeInput", () => {
  it("rejects a malformed eventId, and leaves the year bounds to the resolver's VALIDATION envelope", () => {
    expect(eventScopeInput.eventId.safeParse(EVENT.id).success).toBe(true);
    expect(eventScopeInput.eventId.safeParse("not-a-uuid").success).toBe(false);
    expect(eventScopeInput.year.safeParse(2026).success).toBe(true);
    expect(eventScopeInput.year.safeParse(2026.5).success).toBe(false);
    // Out-of-range years pass the schema so resolveEventScope answers with code VALIDATION.
    expect(eventScopeInput.year.safeParse(1999).success).toBe(true);
    expect(eventScopeInput.year.safeParse(2101).success).toBe(true);
  });
});

describe("yearKeyedScopeInput", () => {
  it("keeps the eventId field but does not promise EVENT_REQUIRED for a shared year", () => {
    expect(yearKeyedScopeInput.eventId).toBe(eventScopeInput.eventId);
    expect(eventScopeInput.year.description).toContain("EVENT_REQUIRED");
    expect(yearKeyedScopeInput.year.description).not.toContain("EVENT_REQUIRED");
    expect(yearKeyedScopeInput.year.safeParse(2026).success).toBe(true);
  });
});

describe("resolveToolEventScope", () => {
  it("passes orgId, year and eventId to the shared resolver", async () => {
    await resolveToolEventScope("org-1", { year: MATCHED_YEAR, eventId: EVENT.id });
    expect(mockResolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: MATCHED_YEAR, eventId: EVENT.id });
  });

  it("returns the event for an explicit eventId", async () => {
    await expect(resolveToolEventScope("org-1", { eventId: EVENT.id })).resolves.toEqual({
      kind: "event",
      event: { id: EVENT.id, name: EVENT.name, slug: EVENT.slug, startDate: EVENT.startDate },
    });
  });

  it("returns the event for a year with exactly one event", async () => {
    const scope = await resolveToolEventScope("org-1", { year: MATCHED_YEAR });
    expect(scope).toMatchObject({ kind: "event", event: { id: EVENT.id } });
  });

  it("keeps the annual path for a year with no event", async () => {
    await expect(resolveToolEventScope("org-1", { year: ANNUAL_YEAR })).resolves.toEqual({
      kind: "annual",
      year: ANNUAL_YEAR,
    });
  });

  it("throws EVENT_REQUIRED with every candidate for an ambiguous year", async () => {
    const err = await resolveToolEventScope("org-1", { year: AMBIGUOUS_YEAR }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EventScopeError);
    expect((err as EventScopeError).toJSON()).toEqual({
      error: `Year ${AMBIGUOUS_YEAR} matches more than one event; specify eventId`,
      code: "EVENT_REQUIRED",
      details: {
        year: AMBIGUOUS_YEAR,
        candidates: [
          { id: EVENT.id, name: EVENT.name, slug: EVENT.slug, startDate: EVENT.startDate, endDate: EVENT.endDate },
          expect.objectContaining({ slug: "regional-2027", startDate: "2027-08-01" }),
        ],
      },
    });
    // Candidates are the API's EventCandidate shape: no status field leaks.
    expect(JSON.stringify((err as EventScopeError).toJSON())).not.toContain("published");
  });

  it("throws NOT_FOUND for a foreign or unknown eventId", async () => {
    const err = await resolveToolEventScope("org-1", { eventId: FOREIGN_EVENT_ID }).catch((e: unknown) => e);
    expect((err as EventScopeError).code).toBe("NOT_FOUND");
    expect((err as EventScopeError).message).toBe(`Event not found: ${FOREIGN_EVENT_ID}`);
  });

  it("throws VALIDATION for a year that disagrees with the event", async () => {
    mockResolveEventScope.mockResolvedValueOnce({ status: "year_mismatch", eventId: EVENT.id, year: 2020 });
    const err = await resolveToolEventScope("org-1", { eventId: EVENT.id, year: 2020 }).catch((e: unknown) => e);
    expect((err as EventScopeError).toJSON()).toEqual({
      error: `Event ${EVENT.id} does not belong to year 2020`,
      code: "VALIDATION",
      details: { fields: { year: "Does not match eventId" } },
    });
  });

  it("throws VALIDATION for an out-of-range year and for no scope", async () => {
    mockResolveEventScope.mockResolvedValueOnce({ status: "invalid_year", year: 1850 });
    await expect(resolveToolEventScope("org-1", { year: 1850 })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(resolveToolEventScope("org-1", {})).rejects.toMatchObject({
      code: "VALIDATION",
      message: "Specify eventId or year",
    });
  });
});

describe("resolveToolEventScope with write access (ADR-128/132)", () => {
  const WRITE = { access: "write" } as const;

  it("reads an archived event by default", async () => {
    // Arrange
    const params = { eventId: ARCHIVED_EVENT.id };

    // Act
    const scope = await resolveToolEventScope("org-1", params);

    // Assert
    expect(scope).toMatchObject({ kind: "event", event: { id: ARCHIVED_EVENT.id } });
  });

  it("refuses an archived eventId with EVENT_READ_ONLY and its id", async () => {
    // Arrange
    const params = { eventId: ARCHIVED_EVENT.id };

    // Act
    const err = await resolveToolEventScope("org-1", params, WRITE).catch((e: unknown) => e);

    // Assert
    expect((err as EventScopeError).toJSON()).toEqual({
      error: EVENT_READ_ONLY_MESSAGE,
      code: "EVENT_READ_ONLY",
      details: { eventId: ARCHIVED_EVENT.id },
    });
  });

  it("refuses a year whose only event is archived", async () => {
    // Arrange
    const params = { year: ARCHIVED_YEAR };

    // Act
    const err = await resolveToolEventScope("org-1", params, WRITE).catch((e: unknown) => e);

    // Assert
    expect(err).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: ARCHIVED_EVENT.id } });
  });

  it("still writes to a published event", async () => {
    // Arrange
    const params = { eventId: EVENT.id };

    // Act
    const scope = await resolveToolEventScope("org-1", params, WRITE);

    // Assert
    expect(scope).toMatchObject({ kind: "event", event: { id: EVENT.id } });
  });

  it("drops archived candidates from EVENT_REQUIRED, never picking the one left", async () => {
    // Arrange
    const params = { year: MIXED_ARCHIVED_YEAR };

    // Act
    const err = await resolveToolEventScope("org-1", params, WRITE).catch((e: unknown) => e);

    // Assert
    expect((err as EventScopeError).toJSON()).toEqual({
      error: `Year ${MIXED_ARCHIVED_YEAR} needs an eventId; specify one of the listed events`,
      code: "EVENT_REQUIRED",
      details: { year: MIXED_ARCHIVED_YEAR, candidates: [expect.objectContaining({ id: SECOND_EVENT.id })] },
    });
  });

  it("refuses with EVENT_READ_ONLY when every candidate is archived", async () => {
    // Arrange
    const params = { year: ALL_ARCHIVED_YEAR };

    // Act
    const err = await resolveToolEventScope("org-1", params, WRITE).catch((e: unknown) => e);

    // Assert
    expect((err as EventScopeError).toJSON()).toEqual({ error: EVENT_READ_ONLY_MESSAGE, code: "EVENT_READ_ONLY" });
  });

  it("keeps a hidden draft NOT_FOUND, checking visibility before the archive rule", async () => {
    // Arrange
    mockResolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...EVENT, status: "draft" } });
    const options = { ...WRITE, isEventVisible: (event: { status: string }) => event.status !== "draft" };

    // Act
    const err = await resolveToolEventScope("org-1", { eventId: EVENT.id }, options).catch((e: unknown) => e);

    // Assert
    expect(err).toMatchObject({ code: "NOT_FOUND" });
  });

  it("forwards write access through the yeared resolver", async () => {
    // Arrange
    const params = { eventId: ARCHIVED_EVENT.id };

    // Act
    const err = await resolveYearedToolEventScope("org-1", params, WRITE).catch((e: unknown) => e);

    // Assert
    expect(err).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(mockGetEventCampYear).not.toHaveBeenCalled();
  });

  it("returns the read-only envelope through safeHandler", async () => {
    // Arrange
    const run = () => resolveToolEventScope("org-1", { eventId: ARCHIVED_EVENT.id }, WRITE);

    // Act
    const body = scopeError(await safeHandler(run));

    // Assert
    expect(body).toEqual({
      error: EVENT_READ_ONLY_MESSAGE,
      code: "EVENT_READ_ONLY",
      details: { eventId: ARCHIVED_EVENT.id },
    });
  });
});

describe("resolveOptionalToolEventScope", () => {
  it("returns undefined without querying when neither param is sent", async () => {
    await expect(resolveOptionalToolEventScope("org-1", {})).resolves.toBeUndefined();
    expect(mockResolveEventScope).not.toHaveBeenCalled();
  });
});

describe("tryResolveToolEventScope", () => {
  it("returns undefined for an ambiguous year instead of throwing", async () => {
    await expect(tryResolveToolEventScope("org-1", { year: AMBIGUOUS_YEAR })).resolves.toBeUndefined();
  });

  it("rethrows an unexpected error", async () => {
    mockResolveEventScope.mockRejectedValueOnce(new Error("db down"));
    await expect(tryResolveToolEventScope("org-1", { year: MATCHED_YEAR })).rejects.toThrow("db down");
  });
});

describe("resolveYearedToolEventScope", () => {
  it("labels an event with its start year when no year is sent", async () => {
    await expect(resolveYearedToolEventScope("org-1", { eventId: EVENT.id })).resolves.toMatchObject({
      kind: "event",
      year: 2026,
    });
  });

  it("keeps an explicit year on the event path", async () => {
    await expect(
      resolveYearedToolEventScope("org-1", { eventId: EVENT.id, year: MATCHED_YEAR }),
    ).resolves.toMatchObject({
      kind: "event",
      year: MATCHED_YEAR,
    });
  });

  it("labels an event with its legacy camp year before its start year", async () => {
    mockResolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...EVENT, startDate: null } });
    mockGetEventCampYear.mockResolvedValueOnce(2024);
    await expect(resolveYearedToolEventScope("org-1", { eventId: EVENT.id })).resolves.toMatchObject({
      kind: "event",
      year: 2024,
    });
    expect(mockGetEventCampYear).toHaveBeenCalledWith("org-1", expect.objectContaining({ id: EVENT.id }));
  });

  it("does not look up the camp year when the caller sends one", async () => {
    await resolveYearedToolEventScope("org-1", { eventId: EVENT.id, year: MATCHED_YEAR });
    expect(mockGetEventCampYear).not.toHaveBeenCalled();
  });

  it("asks for year when the event is undated and has no legacy camp year", async () => {
    mockResolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...EVENT, startDate: null } });
    await expect(resolveYearedToolEventScope("org-1", { eventId: EVENT.id })).rejects.toMatchObject({
      code: "VALIDATION",
      message: "This event has no start date or camp year. Specify year as well",
    });
  });

  it("requires a scope unless defaultToActiveYear is set", async () => {
    await expect(resolveYearedToolEventScope("org-1", {})).rejects.toMatchObject({ code: "VALIDATION" });
    expect(mockGetActiveYear).not.toHaveBeenCalled();
  });

  it("uses the configured active camp year, never the clock, with defaultToActiveYear", async () => {
    mockGetActiveYear.mockResolvedValueOnce({ year: ANNUAL_YEAR });
    await expect(resolveYearedToolEventScope("org-1", {}, { defaultToActiveYear: true })).resolves.toEqual({
      kind: "annual",
      year: ANNUAL_YEAR,
    });
    expect(mockResolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: ANNUAL_YEAR, eventId: undefined });
  });

  it("fails with VALIDATION when no camp year is active and no scope is sent", async () => {
    await expect(resolveYearedToolEventScope("org-1", {}, { defaultToActiveYear: true })).rejects.toMatchObject({
      code: "VALIDATION",
      message: "Specify eventId or year: no active camp year is configured",
    });
    expect(mockResolveEventScope).not.toHaveBeenCalled();
  });
});

describe("describeScope", () => {
  it("labels both paths", () => {
    expect(describeScope({ kind: "annual", year: ANNUAL_YEAR })).toEqual({
      kind: "annual",
      year: ANNUAL_YEAR,
      eventId: null,
    });
    expect(describeScope({ kind: "event", event: { ...EVENT }, year: 2026 })).toEqual({
      kind: "event",
      eventId: EVENT.id,
      eventName: EVENT.name,
      eventSlug: EVENT.slug,
      year: 2026,
    });
  });
});

describe("safeHandler with an event-scope error", () => {
  it("returns the REST-shaped JSON envelope instead of a sanitized message", async () => {
    const result = await safeHandler(() => resolveToolEventScope("org-1", { year: AMBIGUOUS_YEAR }));
    const body = scopeError(result);
    expect(body.code).toBe("EVENT_REQUIRED");
    expect((body.details as { candidates: unknown[] }).candidates).toHaveLength(2);
  });
});

describe("shelterToolScope", () => {
  const event = { id: "11111111-1111-4111-8111-111111111111", name: "Burn", slug: "burn", startDate: "2026-08-30" };

  it("moves a year-only call that resolved to one event back to that year's annual rows", () => {
    expect(shelterToolScope({ kind: "event", event }, { year: 2026 })).toEqual({ kind: "annual", year: 2026 });
    expect(shelterToolScope({ kind: "event", event, year: 2026 }, { year: 2026 })).toEqual({
      kind: "annual",
      year: 2026,
    });
  });

  it("keeps the event scope when eventId was sent explicitly", () => {
    const scope = { kind: "event", event, year: 2026 } as const;
    expect(shelterToolScope(scope, { eventId: event.id })).toBe(scope);
  });

  it("passes an annual scope through unchanged", () => {
    const scope = { kind: "annual", year: 2025 } as const;
    expect(shelterToolScope(scope, { year: 2025 })).toBe(scope);
  });
});
