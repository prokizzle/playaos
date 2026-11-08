import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { describe, expect, it } from "vitest";

import type { EventScopeResolution } from "./event-scope";
import { assertEventScopeWritable } from "./event-scope-write";

const MAIN = "11111111-1111-4111-8111-111111111111";
const REGIONAL = "22222222-2222-4222-8222-222222222222";
const event = (id: string, status: string) => ({
  id,
  name: id === MAIN ? "Main" : "Regional",
  slug: id === MAIN ? "main" : "regional",
  status,
  startDate: "2027-08-29",
  endDate: null,
});

function refusal(resolution: EventScopeResolution): unknown {
  try {
    assertEventScopeWritable(resolution);
  } catch (error) {
    return error;
  }
  throw new Error("expected EventReadOnlyError");
}

describe("assertEventScopeWritable (ADR-128/132)", () => {
  it("refuses an archived event and carries its id", () => {
    // Act
    const error = refusal({ status: "event", event: event(MAIN, "archived") });

    // Assert
    expect(error).toBeInstanceOf(EventReadOnlyError);
    expect(error).toMatchObject({ code: "EVENT_READ_ONLY", extra: { eventId: MAIN } });
  });

  it.each(["published", "draft"])("returns a %s event unchanged", (status) => {
    // Arrange
    const resolution: EventScopeResolution = { status: "event", event: event(MAIN, status) };

    // Act + Assert
    expect(assertEventScopeWritable(resolution)).toBe(resolution);
  });

  it("drops archived candidates and keeps the request ambiguous", () => {
    // Arrange
    const resolution: EventScopeResolution = {
      status: "event_required",
      year: 2027,
      candidates: [event(MAIN, "archived"), event(REGIONAL, "published")],
    };

    // Act
    const result = assertEventScopeWritable(resolution);

    // Assert: one writable candidate is still event_required; the caller names the event.
    expect(result).toEqual({ status: "event_required", year: 2027, candidates: [event(REGIONAL, "published")] });
    expect(resolution.candidates).toHaveLength(2);
  });

  it("returns an ambiguous year with no archived candidate unchanged", () => {
    // Arrange
    const resolution: EventScopeResolution = {
      status: "event_required",
      year: 2027,
      candidates: [event(MAIN, "published"), event(REGIONAL, "draft")],
    };

    // Act + Assert
    expect(assertEventScopeWritable(resolution)).toBe(resolution);
  });

  it("refuses an ambiguous year whose candidates are all archived, with no single event id", () => {
    // Act
    const error = refusal({
      status: "event_required",
      year: 2027,
      candidates: [event(MAIN, "archived"), event(REGIONAL, "archived")],
    });

    // Assert
    expect(error).toBeInstanceOf(EventReadOnlyError);
    expect((error as EventReadOnlyError).extra).toBeUndefined();
  });

  it.each<EventScopeResolution>([
    { status: "annual", year: 2027 },
    { status: "event_not_found", eventId: MAIN },
    { status: "year_mismatch", eventId: MAIN, year: 2026 },
    { status: "invalid_year", year: 1900 },
    { status: "scope_required" },
  ])("passes $status through unchanged", (resolution) => {
    expect(assertEventScopeWritable(resolution)).toBe(resolution);
  });
});
