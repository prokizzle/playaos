import { describe, expect, it } from "vitest";

import { STATUS_CONFIG } from "./page-config";

describe("STATUS_CONFIG", () => {
  it("includes a draft group labelled 'Application Started' first", () => {
    expect(STATUS_CONFIG[0]).toEqual({ value: "draft", label: "Application Started", color: "neutral" });
  });

  it("renames the pending group to 'Application Submitted'", () => {
    const pending = STATUS_CONFIG.find((s) => s.value === "pending");
    expect(pending?.label).toBe("Application Submitted");
  });

  it("preserves the existing later groups", () => {
    const values = STATUS_CONFIG.map((s) => s.value);
    expect(values).toContain("invite_sent");
    expect(values).toContain("interview_scheduled");
    expect(values).toContain("interviewed");
    expect(values).toContain("approved");
    expect(values).toContain("waitlisted");
    expect(values).toContain("rejected");
  });

  it("includes interviewed between interview_scheduled and approved", () => {
    const values = STATUS_CONFIG.map((s) => s.value);
    const scheduledIdx = values.indexOf("interview_scheduled");
    const interviewedIdx = values.indexOf("interviewed");
    const approvedIdx = values.indexOf("approved");
    expect(scheduledIdx).toBeLessThan(interviewedIdx);
    expect(interviewedIdx).toBeLessThan(approvedIdx);
  });
});
