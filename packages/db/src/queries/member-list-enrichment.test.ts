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
  mocks.from.mockReturnValue({ where: mocks.where });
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
  it("preserves the existing general list's all-annual-years behavior", async () => {
    mocks.where.mockReturnValueOnce({ orderBy: mocks.orderBy }).mockResolvedValueOnce([]);
    const result = await getMemberListEnrichment("org-1", ["p1"], 2030);
    expect(result.get("p1")?.yearsAttended).toEqual([2023, 2024, 2025, 2030]);
    expect(mocks.select).toHaveBeenCalledTimes(2);
  });
});
