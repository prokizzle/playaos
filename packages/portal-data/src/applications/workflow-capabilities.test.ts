import { describe, expect, it } from "vitest";

import { getApplicationWorkflowCapabilities } from "./workflow-capabilities";

describe("getApplicationWorkflowCapabilities", () => {
  it("disables every write for a read-only key", () => {
    const result = getApplicationWorkflowCapabilities({ status: "pending", agreesToPrinciples: true, canWrite: false });
    expect(result.transitions.every((item) => !item.enabled && item.reason)).toBe(true);
    expect(result.invite.enabled).toBe(false);
    expect(result.interviewNote.enabled).toBe(false);
    expect(result.annotations).toEqual({ notes: false, tags: false, scores: false });
  });
  it("uses canonical principles and interview preconditions", () => {
    const result = getApplicationWorkflowCapabilities({ status: "pending", agreesToPrinciples: false, canWrite: true });
    expect(result.transitions.find((item) => item.to === "approved")).toMatchObject({
      enabled: false,
      reason: "Applicant has not agreed to camp principles",
    });
    expect(result.transitions.find((item) => item.to === "interviewed")?.enabled).toBe(false);
    expect(result.invite.enabled).toBe(true);
    expect(result.transitions.find((item) => item.to === "waitlisted")?.enabled).toBe(true);
  });
  it("terminal applications retain annotations but cannot transition", () => {
    const result = getApplicationWorkflowCapabilities({ status: "approved", agreesToPrinciples: true, canWrite: true });
    expect(result.transitions.every((item) => !item.enabled)).toBe(true);
    expect(result.invite.enabled).toBe(false);
    expect(result.interviewNote.enabled).toBe(true);
    expect(result.annotations.notes).toBe(true);
  });
  it("unknown status cannot enable transitions", () => {
    expect(
      getApplicationWorkflowCapabilities({ status: "future", canWrite: true }).transitions.every(
        (item) => !item.enabled,
      ),
    ).toBe(true);
  });
});
