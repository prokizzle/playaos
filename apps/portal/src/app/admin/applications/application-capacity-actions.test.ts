import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { checkCapacity, getActiveInterviewerCount, getApplicationListScope, getApprovedCount } from "./actions";
import { drizzleSelectQueue, mockApplicationScope, mockCapacity, resetDrizzleMock } from "./actions.test-harness";

describe("checkCapacity", () => {
  it("returns not at capacity when CAMP_CAPACITY is 0 or unset", async () => {
    const result = await checkCapacity();
    expect(result).toEqual({ atCapacity: false, current: 0, limit: 0 });
  });

  it("reports no capacity without reading it when no scope resolves", async () => {
    mockApplicationScope.mockResolvedValueOnce({ status: "no_active_year" });
    mockCapacity.getApplicationCapacityForOrg.mockClear();
    expect(await checkCapacity()).toEqual({ atCapacity: false, current: 0, limit: 0 });
    expect(mockCapacity.getApplicationCapacityForOrg).not.toHaveBeenCalled();
  });
});

describe("getApprovedCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    mockCapacity.getApprovedApplicationCount.mockResolvedValue(0);
  });

  it("returns count of approved applications for current year", async () => {
    mockCapacity.getApprovedApplicationCount.mockResolvedValueOnce(5);

    const result = await getApprovedCount();
    expect(result).toBe(5);
    expect(mockCapacity.getApprovedApplicationCount).toHaveBeenCalledWith("org-1", expect.anything(), { year: 2026 });
  });

  it("counts the active year's single event, never the clock year", async () => {
    mockApplicationScope.mockResolvedValueOnce({ status: "resolved", year: 2026, eventId: "event-1" });
    mockCapacity.getApprovedApplicationCount.mockResolvedValueOnce(2);
    expect(await getApprovedCount()).toBe(2);
    expect(mockCapacity.getApprovedApplicationCount).toHaveBeenCalledWith("org-1", expect.anything(), {
      year: 2026,
      eventId: "event-1",
    });
  });

  it("returns 0 without counting when no scope resolves", async () => {
    mockApplicationScope.mockResolvedValueOnce({ status: "event_required", year: 2026, candidates: [] });
    expect(await getApprovedCount()).toBe(0);
    expect(mockCapacity.getApprovedApplicationCount).not.toHaveBeenCalled();
  });

  it("returns 0 when count is null/empty", async () => {
    mockCapacity.getApprovedApplicationCount.mockResolvedValueOnce(0);

    const result = await getApprovedCount();
    expect(result).toBe(0);
  });
});

describe("getApplicationListScope", () => {
  it("reports the resolved scope for the active camp year", async () => {
    expect(await getApplicationListScope()).toBe("resolved");
    expect(mockApplicationScope).toHaveBeenCalledWith("org-1");
  });

  it("reports an unresolved outcome so the page can show its notice", async () => {
    mockApplicationScope.mockResolvedValueOnce({ status: "event_required", year: 2026, candidates: [] });
    expect(await getApplicationListScope()).toBe("event_required");
  });
});

describe("getActiveInterviewerCount", () => {
  beforeEach(() => {
    resetDrizzleMock();
  });

  it("returns 0 when no active interviewers", async () => {
    drizzleSelectQueue.push([{ count: 0 }]);
    const result = await getActiveInterviewerCount();
    expect(result).toBe(0);
  });

  it("returns the count of active interviewers scoped to the org", async () => {
    drizzleSelectQueue.push([{ count: 3 }]);
    const result = await getActiveInterviewerCount();
    expect(result).toBe(3);
  });

  it("returns 0 when select result is empty", async () => {
    drizzleSelectQueue.push([]);
    const result = await getActiveInterviewerCount();
    expect(result).toBe(0);
  });
});
