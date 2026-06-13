import { describe, expect, it } from "vitest";

import { classifyFailure, isPermanentFailure } from "../failure-classification";

describe("classifyFailure", () => {
  it("returns null for transient SMTP codes", () => {
    expect(classifyFailure(450, "mailbox full")).toBeNull();
    expect(classifyFailure(451, "temporary failure")).toBeNull();
    expect(classifyFailure(421, "service unavailable")).toBeNull();
  });

  it("returns permanent_invalid for generic 5xx codes", () => {
    expect(classifyFailure(500, "internal server error")).toBe("permanent_invalid");
    expect(classifyFailure(501, "not implemented")).toBe("permanent_invalid");
    expect(classifyFailure(503, "bad sequence of commands")).toBe("permanent_invalid");
  });

  it("returns permanent_invalid for hard bounces", () => {
    expect(classifyFailure(550, "mailbox not found")).toBe("permanent_invalid");
    expect(classifyFailure(551, "user not local")).toBe("permanent_invalid");
    expect(classifyFailure(554, "transaction failed")).toBe("permanent_invalid");
  });

  it("returns permanent_complaint for complaint-containing hard bounces", () => {
    expect(classifyFailure(550, "spam report from ISP")).toBe("permanent_complaint");
    expect(classifyFailure(550, "abuse report received")).toBe("permanent_complaint");
    expect(classifyFailure(550, "ARF feedback")).toBe("permanent_complaint");
  });

  it("returns permanent_suppressed for suppressed-address hard bounces", () => {
    expect(classifyFailure(550, "address suppressed")).toBe("permanent_suppressed");
    expect(classifyFailure(550, "user unsubscribed")).toBe("permanent_suppressed");
    expect(classifyFailure(550, "opt-out confirmed")).toBe("permanent_suppressed");
  });

  it("prioritizes complaint over suppressed over generic hard bounce", () => {
    expect(classifyFailure(550, "spam report: address suppressed")).toBe("permanent_complaint");
  });

  it("returns null for null SMTP code", () => {
    expect(classifyFailure(null, "some error")).toBeNull();
  });
});

describe("isPermanentFailure", () => {
  it("returns true for all permanent classifications", () => {
    expect(isPermanentFailure("permanent_invalid")).toBe(true);
    expect(isPermanentFailure("permanent_complaint")).toBe(true);
    expect(isPermanentFailure("permanent_suppressed")).toBe(true);
  });

  it("returns false for null", () => {
    expect(isPermanentFailure(null)).toBe(false);
  });
});
