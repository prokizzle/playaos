import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { ForbiddenError } from "@playa-os/portal-infra/errors";

import { checkCapacity, getActiveInterviewerCount } from "./actions";
import {
  ANNUAL_TOKEN,
  drizzleSelectQueue,
  mockCapacity,
  mockRenderedScope,
  resetDrizzleMock,
} from "./actions.test-harness";

describe("checkCapacity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns not at capacity when CAMP_CAPACITY is 0 or unset", async () => {
    const result = await checkCapacity(ANNUAL_TOKEN);
    expect(result).toEqual({ atCapacity: false, current: 0, limit: 0 });
    expect(mockCapacity.getApplicationCapacityForOrg).toHaveBeenCalledWith("org-1", expect.anything(), { year: 2026 });
  });

  it("reads the rendered event's capacity, re-authorized from its token", async () => {
    mockRenderedScope.mockResolvedValueOnce({ kind: "event", event: { id: "event-1" }, year: 2026 });
    await checkCapacity("event-1");
    expect(mockRenderedScope).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", role: "admin" }),
      "event-1",
      "manage",
      { access: "read" },
    );
    expect(mockCapacity.getApplicationCapacityForOrg).toHaveBeenCalledWith("org-1", expect.anything(), {
      year: 2026,
      eventId: "event-1",
    });
  });

  it("reports no capacity without reading it when the token is refused", async () => {
    mockRenderedScope.mockRejectedValueOnce(new ForbiddenError("Event scope is no longer current"));
    expect(await checkCapacity("annual:2025")).toEqual({ atCapacity: false, current: 0, limit: 0 });
    expect(mockCapacity.getApplicationCapacityForOrg).not.toHaveBeenCalled();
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
