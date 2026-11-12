import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ select: vi.fn(), from: vi.fn(), where: vi.fn(), orderBy: vi.fn() }));
vi.mock("../client", () => ({ dbAdmin: { select: mocks.select } }));

import { getMemberListEnrichment } from "./profiles";

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-11T12:00:00Z"));
  mocks.select.mockReturnValue({ from: mocks.from });
  mocks.from.mockReturnValue({ where: mocks.where, leftJoin: () => ({ where: mocks.where }) });
  mocks.where.mockReturnValue({ orderBy: mocks.orderBy });
  mocks.orderBy.mockResolvedValue([
    { userId: "p1", year: 2023, attendanceResponse: "attending" },
    { userId: "p1", year: 2024, attendanceResponse: "not_attending" },
    { userId: "p1", year: 2025, attendanceResponse: null },
    { userId: "p1", year: 2030, attendanceResponse: "attending", shelterWizardDone: true },
  ]);
});
afterEach(() => vi.useRealTimers());
describe("member directory enrichment", () => {
  it("includes only confirmed past attendance, preserves future active-year planning and skips private shelter lookups", async () => {
    const result = await getMemberListEnrichment("org-1", ["p1"], 2030, { directory: true });
    expect(result.get("p1")).toMatchObject({ yearsAttended: [2023], attendanceResponse: "attending" });
    expect(mocks.select).toHaveBeenCalledTimes(1);
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]);
    expect(query.sql).toContain('"member_camp_years"."org_id"');
    expect(query.params).toEqual(["org-1", "p1"]);
  });
  it("keeps missing profiles empty and ignores rows outside the requested page", async () => {
    mocks.orderBy.mockResolvedValue([{ userId: "other", year: 2026, attendanceResponse: "attending" }]);
    const result = await getMemberListEnrichment("org-1", ["p1"], 2030, { directory: true });
    expect(result.get("p1")).toMatchObject({ yearsAttended: [], attendanceResponse: null });
    expect(result.has("other")).toBe(false);
  });
  it("does not query for an empty page", async () => {
    expect(await getMemberListEnrichment("org-1", [], 2030, { directory: true })).toEqual(new Map());
    expect(mocks.select).not.toHaveBeenCalled();
  });
  it("fails annual lookups rather than fabricating history", async () => {
    mocks.orderBy.mockRejectedValue(new Error("unavailable"));
    await expect(getMemberListEnrichment("org-1", ["p1"], 2030, { directory: true })).rejects.toThrow("unavailable");
  });
  it("uses the selected event's participation response over the camp-year response", async () => {
    // Chain order: camp-years (where -> orderBy), event participations (where resolves
    // rows), then year shelters (where resolves []).
    mocks.where
      .mockReturnValueOnce({ orderBy: mocks.orderBy })
      .mockResolvedValueOnce([{ userId: "p1", attendanceResponse: "not_attending" }])
      .mockResolvedValueOnce([]);
    const result = await getMemberListEnrichment("org-1", ["p1"], 2030, { eventId: "event-1" });
    expect(result.get("p1")?.attendanceResponse).toBe("not_attending");
    const participationQuery = new PgDialect().sqlToQuery(mocks.where.mock.calls[1][0]);
    expect(participationQuery.sql).toContain('"event_participations"."event_id"');
    expect(participationQuery.params).toEqual([
      "org-1",
      "event-1",
      "pending",
      "confirmed",
      "waitlisted",
      "legacy_unknown",
      "p1",
    ]);
  });
  it("clears the camp-year response for members with no visible row in the selected event", async () => {
    mocks.orderBy.mockResolvedValue([{ userId: "p1", year: 2030, attendanceResponse: "attending" }]);
    mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy }).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const result = await getMemberListEnrichment("org-1", ["p1"], 2030, { eventId: "event-1" });
    expect(result.get("p1")?.attendanceResponse).toBeNull();
  });
  it("reads the shelter-wizard state from the selected event's participation details (playa-0i3qp.11.2.69)", async () => {
    // The annual row says the wizard is done; the member finished it only for the other event.
    mocks.orderBy.mockResolvedValue([
      { userId: "p1", year: 2030, attendanceResponse: "attending", shelterWizardDone: true },
    ]);
    const eventRows = {
      "event-done": [{ userId: "p1", attendanceResponse: "attending", shelterWizardDone: true }],
      "event-open": [{ userId: "p1", attendanceResponse: "attending", shelterWizardDone: false }],
      "event-none": [{ userId: "p1", attendanceResponse: "attending", shelterWizardDone: null }],
    };
    for (const [eventId, rows] of Object.entries(eventRows)) {
      mocks.where.mockReset();
      mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy }).mockResolvedValueOnce(rows).mockResolvedValueOnce([]);
      const result = await getMemberListEnrichment("org-1", ["p1"], 2030, { eventId });
      expect(result.get("p1")?.shelterWizardDone).toBe(rows[0]?.shelterWizardDone);
    }
  });
  it("clears the camp-year wizard state for members with no visible row in the selected event", async () => {
    mocks.orderBy.mockResolvedValue([
      { userId: "p1", year: 2030, attendanceResponse: "attending", shelterWizardDone: true },
    ]);
    mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy }).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const result = await getMemberListEnrichment("org-1", ["p1"], 2030, { eventId: "event-1" });
    expect(result.get("p1")?.shelterWizardDone).toBeNull();
  });
  it("keeps the camp-year wizard state on the annual path", async () => {
    mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy }).mockResolvedValueOnce([]);
    const result = await getMemberListEnrichment("org-1", ["p1"], 2030);
    expect(result.get("p1")?.shelterWizardDone).toBe(true);
  });
  it("reads the selected event's shelters, never its year's (ADR-132)", async () => {
    mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy }).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await getMemberListEnrichment("org-1", ["p1"], 2030, { eventId: "event-1" });
    const shelterQuery = new PgDialect().sqlToQuery(mocks.where.mock.calls[2][0]);
    expect(shelterQuery.sql).toContain('"shelters"."event_id"');
    expect(shelterQuery.sql).not.toContain('"shelters"."year"');
    expect(shelterQuery.params).toEqual(["org-1", "event-1"]);
  });
  it("reads the year's event-less shelters on the annual path", async () => {
    mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy }).mockResolvedValueOnce([]);
    await getMemberListEnrichment("org-1", ["p1"], 2030);
    const shelterQuery = new PgDialect().sqlToQuery(mocks.where.mock.calls[1][0]);
    expect(shelterQuery.sql).toContain('"shelters"."year"');
    // An event's shelter of the same year is never an annual shelter.
    expect(shelterQuery.sql).toContain('"shelters"."event_id" is null');
    expect(shelterQuery.params).toEqual(["org-1", 2030]);
  });
  it("reads no shelter context with no configured year and no event", async () => {
    mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy });
    const result = await getMemberListEnrichment("org-1", ["p1"], null);
    expect(result.get("p1")?.yearsAttended).toEqual([2023, 2024, 2025, 2030]);
    expect(mocks.select).toHaveBeenCalledTimes(1);
  });
  it("preserves the existing general list's all-annual-years behavior", async () => {
    mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy }).mockResolvedValueOnce([]);
    const result = await getMemberListEnrichment("org-1", ["p1"], 2030);
    expect(result.get("p1")?.yearsAttended).toEqual([2023, 2024, 2025, 2030]);
    expect(mocks.select).toHaveBeenCalledTimes(2);
  });
});
