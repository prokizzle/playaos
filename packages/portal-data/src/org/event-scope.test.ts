import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  getEventById: vi.fn(),
  eventMatchesYear: vi.fn(),
  resolveYearOnlyEvent: vi.fn(),
  legacyCampYearDetails: { orgId: "org_id", eventId: "event_id" },
  dbAdmin: { query: { legacyCampYearDetails: { findFirst: vi.fn() } } },
}));

vi.mock("@playa-os/db", () => db);

import { getEventCampYear, resolveEventScope } from "./event-scope";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const main = {
  id: EVENT_ID,
  name: "Main",
  slug: "main",
  status: "published",
  startDate: "2027-08-29",
  endDate: "2027-09-06",
};
const regional = { ...main, id: "22222222-2222-4222-8222-222222222222", slug: "regional", startDate: "2027-05-01" };

describe("resolveEventScope (ADR-132)", () => {
  beforeEach(() => {
    db.getEventById.mockReset();
    db.eventMatchesYear.mockReset();
    db.resolveYearOnlyEvent.mockReset();
  });

  it("uses an explicit org-owned event and drops non-contract columns", async () => {
    db.getEventById.mockResolvedValue({ ...main, orgId: "org-1", capacity: 40 });

    await expect(resolveEventScope({ orgId: "org-1", eventId: EVENT_ID })).resolves.toEqual({
      status: "event",
      event: main,
    });
    expect(db.getEventById).toHaveBeenCalledWith("org-1", EVENT_ID);
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it("accepts a year that agrees with the eventId and rejects one that does not", async () => {
    db.getEventById.mockResolvedValue({ ...main, orgId: "org-1" });

    db.eventMatchesYear.mockResolvedValue(true);
    await expect(resolveEventScope({ orgId: "org-1", eventId: EVENT_ID, year: 2027 })).resolves.toMatchObject({
      status: "event",
    });

    db.eventMatchesYear.mockResolvedValue(false);
    await expect(resolveEventScope({ orgId: "org-1", eventId: EVENT_ID, year: 2026 })).resolves.toEqual({
      status: "year_mismatch",
      eventId: EVENT_ID,
      year: 2026,
    });
    expect(db.eventMatchesYear).toHaveBeenLastCalledWith("org-1", EVENT_ID, 2026);
  });

  it("reports a foreign or malformed eventId as not found without querying a malformed one", async () => {
    db.getEventById.mockResolvedValue(undefined);
    await expect(resolveEventScope({ orgId: "org-1", eventId: EVENT_ID })).resolves.toEqual({
      status: "event_not_found",
      eventId: EVENT_ID,
    });

    db.getEventById.mockClear();
    await expect(resolveEventScope({ orgId: "org-1", eventId: "not-a-uuid" })).resolves.toEqual({
      status: "event_not_found",
      eventId: "not-a-uuid",
    });
    expect(db.getEventById).not.toHaveBeenCalled();
  });

  it("keeps a year with no event on the annual path, unchanged", async () => {
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "missing" });

    await expect(resolveEventScope({ orgId: "org-1", year: 2026 })).resolves.toEqual({ status: "annual", year: 2026 });
    expect(db.resolveYearOnlyEvent).toHaveBeenCalledWith("org-1", 2026);
  });

  it("maps a year with exactly one event to that event", async () => {
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "matched", event: main });

    await expect(resolveEventScope({ orgId: "org-1", year: 2027 })).resolves.toEqual({ status: "event", event: main });
  });

  it("requires an eventId when the year matches several events", async () => {
    db.resolveYearOnlyEvent.mockResolvedValue({ status: "ambiguous", candidates: [regional, main] });

    await expect(resolveEventScope({ orgId: "org-1", year: 2027 })).resolves.toEqual({
      status: "event_required",
      year: 2027,
      candidates: [regional, main],
    });
  });

  it("requires a scope when neither year nor eventId is sent", async () => {
    await expect(resolveEventScope({ orgId: "org-1" })).resolves.toEqual({ status: "scope_required" });
    expect(db.getEventById).not.toHaveBeenCalled();
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
  });

  it.each([1999, 2101, 99999, 2027.5])("rejects year %s before any query", async (year) => {
    await expect(resolveEventScope({ orgId: "org-1", year })).resolves.toEqual({ status: "invalid_year", year });
    await expect(resolveEventScope({ orgId: "org-1", year, eventId: EVENT_ID })).resolves.toEqual({
      status: "invalid_year",
      year,
    });
    expect(db.resolveYearOnlyEvent).not.toHaveBeenCalled();
    expect(db.getEventById).not.toHaveBeenCalled();
  });
});

describe("getEventCampYear (ADR-132)", () => {
  beforeEach(() => {
    db.dbAdmin.query.legacyCampYearDetails.findFirst.mockReset();
  });

  it("prefers the legacy camp-year provenance over the start year", async () => {
    db.dbAdmin.query.legacyCampYearDetails.findFirst.mockResolvedValue({ sourceYear: 2026 });
    await expect(getEventCampYear("org-1", { id: EVENT_ID, startDate: "2027-08-29" })).resolves.toBe(2026);
  });

  it("falls back to the start year when the event has no legacy mapping", async () => {
    db.dbAdmin.query.legacyCampYearDetails.findFirst.mockResolvedValue(undefined);
    await expect(getEventCampYear("org-1", { id: EVENT_ID, startDate: "2027-08-29" })).resolves.toBe(2027);
  });

  it("returns null for an undated, unmapped event", async () => {
    db.dbAdmin.query.legacyCampYearDetails.findFirst.mockResolvedValue(undefined);
    await expect(getEventCampYear("org-1", { id: EVENT_ID, startDate: null })).resolves.toBeNull();
  });
});
