import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The REST resolvers and the MCP tools must pick the same camp year for an event (ADR-132,
 * playa-0i3qp.11.107): the requested year, else the event's legacy camp-year mapping, else its
 * start year. Both read `@playa-os/portal-data/org/event-scope`, so one mock drives both.
 */
const portalData = vi.hoisted(() => ({
  resolveEventScope: vi.fn(),
  getEventCampYear: vi.fn(),
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => portalData);
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2030 }),
}));

import { resolveYearedToolEventScope } from "../../../../packages/mcp/src/tools/event-scope";
import { resolveYearedEventScope } from "./event-scope";

const ORG = "org-1";
const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const base = { id: EVENT_ID, name: "Main", slug: "main", status: "published", endDate: null };

const cases = [
  { label: "a mapped event that starts the next year", startDate: "2027-08-29", mapped: 2026, year: 2026 },
  { label: "an undated mapped event", startDate: null, mapped: 2025, year: 2025 },
  { label: "a dated event with no mapping", startDate: "2027-08-29", mapped: null, year: 2027 },
];

describe("REST and MCP pick the same event camp year (playa-0i3qp.11.107)", () => {
  beforeEach(() => {
    portalData.resolveEventScope.mockReset();
    portalData.getEventCampYear.mockReset();
  });

  it.each(cases)("eventId alone: $label", async ({ startDate, mapped, year }) => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...base, startDate } });
    portalData.getEventCampYear.mockResolvedValue(mapped ?? (startDate ? Number(startDate.slice(0, 4)) : null));

    const rest = await resolveYearedEventScope(ORG, { eventId: EVENT_ID });
    const mcp = await resolveYearedToolEventScope(ORG, { eventId: EVENT_ID });

    expect(rest).toMatchObject({ kind: "event", year });
    expect(mcp).toMatchObject({ kind: "event", year });
  });

  it("an explicit year wins on both", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...base, startDate: "2027-08-29" } });
    portalData.getEventCampYear.mockResolvedValue(2026);

    const rest = await resolveYearedEventScope(ORG, { eventId: EVENT_ID, year: 2027 });
    const mcp = await resolveYearedToolEventScope(ORG, { eventId: EVENT_ID, year: 2027 });

    expect(rest).toMatchObject({ year: 2027 });
    expect(mcp).toMatchObject({ year: 2027 });
  });

  it("both refuse an undated event with no mapping and no year", async () => {
    portalData.resolveEventScope.mockResolvedValue({ status: "event", event: { ...base, startDate: null } });
    portalData.getEventCampYear.mockResolvedValue(null);

    await expect(resolveYearedEventScope(ORG, { eventId: EVENT_ID })).rejects.toMatchObject({
      message: "This event has no start date or camp year. Specify year to read it",
    });
    await expect(resolveYearedToolEventScope(ORG, { eventId: EVENT_ID })).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });
});
