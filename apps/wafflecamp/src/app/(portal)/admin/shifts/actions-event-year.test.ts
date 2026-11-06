import { ApiClientError } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminWorkflow: vi.fn(),
  fetchRosterWithQuotas: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("@/lib/cache", () => ({ invalidate: { adminShifts: mocks.invalidate } }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: vi.fn().mockResolvedValue({
    shifts: { adminWorkflow: mocks.adminWorkflow, fetchRosterWithQuotas: mocks.fetchRosterWithQuotas },
  }),
}));

import { fetchRosterWithQuotas, publishShiftAssignments } from "./actions";

describe("admin shift actions act on the page year (ADR-132)", () => {
  beforeEach(() => {
    mocks.adminWorkflow
      .mockReset()
      .mockResolvedValue({ notificationsSent: 2, notificationsFailed: 0, totalMembers: 2 });
    mocks.fetchRosterWithQuotas.mockReset().mockResolvedValue({ roster: [] });
    mocks.invalidate.mockReset();
  });

  it("publishes for the year the admin page lists", async () => {
    const result = await publishShiftAssignments(2026);
    expect(result).toEqual({
      success: true,
      data: { notificationsSent: 2, notificationsFailed: 0, totalMembers: 2 },
    });
    expect(mocks.adminWorkflow).toHaveBeenCalledExactlyOnceWith({ action: "publish", year: 2026 });
  });

  it("reads the roster for the year the admin page lists", async () => {
    expect(await fetchRosterWithQuotas(2026)).toEqual({ roster: [] });
    expect(mocks.fetchRosterWithQuotas).toHaveBeenCalledExactlyOnceWith(2026);
  });

  it("rejects a malformed year before publishing or reading", async () => {
    const result = await publishShiftAssignments(Number.NaN);
    expect(result.success).toBe(false);
    expect(await fetchRosterWithQuotas(20.5)).toEqual({ error: "Invalid shift year" });
    expect(mocks.adminWorkflow).not.toHaveBeenCalled();
    expect(mocks.fetchRosterWithQuotas).not.toHaveBeenCalled();
  });

  it("returns a choose-an-event error instead of throwing when the year has several events", async () => {
    const ambiguous = new ApiClientError(
      409,
      "EVENT_REQUIRED",
      "Year 2026 matches more than one event; specify eventId",
    );
    mocks.adminWorkflow.mockRejectedValue(ambiguous);
    mocks.fetchRosterWithQuotas.mockRejectedValue(ambiguous);

    const published = await publishShiftAssignments(2026);
    expect(published.success).toBe(false);
    if (!published.success) {
      expect(published.error).toContain("2026 has more than one camp event");
      expect(published.code).toBe("CONFLICT");
    }
    expect(mocks.invalidate).not.toHaveBeenCalled();

    const roster = await fetchRosterWithQuotas(2026);
    expect(roster.error).toContain("2026 has more than one camp event");
  });

  it("does not swallow other roster failures", async () => {
    mocks.fetchRosterWithQuotas.mockRejectedValue(new ApiClientError(500, "INTERNAL", "boom"));
    await expect(fetchRosterWithQuotas(2026)).rejects.toThrow("boom");
  });
});
