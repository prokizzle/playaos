import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { checkCapacity, getActiveInterviewerCount, getApprovedCount } from "./actions";
import { drizzleSelectQueue, mockCapacity, resetDrizzleMock } from "./actions.test-harness";

describe("checkCapacity", () => {
  it("returns not at capacity when CAMP_CAPACITY is 0 or unset", async () => {
    const result = await checkCapacity();
    expect(result).toEqual({ atCapacity: false, current: 0, limit: 0 });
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
  });

  it("returns 0 when count is null/empty", async () => {
    mockCapacity.getApprovedApplicationCount.mockResolvedValueOnce(0);

    const result = await getApprovedCount();
    expect(result).toBe(0);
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
