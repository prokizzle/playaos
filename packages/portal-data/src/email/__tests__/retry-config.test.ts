import { describe, expect, it } from "vitest";

import {
  classifyFailure,
  getBackoffDelay,
  getNextRetryAt,
  isPermanentFailure,
  MAX_RETRIES,
  RETRY_BACKOFF_MS,
} from "../retry-config";

describe("RETRY_BACKOFF_MS", () => {
  it("has 6 tiers matching the backoff schedule", () => {
    expect(RETRY_BACKOFF_MS).toHaveLength(6);
    expect(RETRY_BACKOFF_MS[0]).toBe(60_000);
    expect(RETRY_BACKOFF_MS[5]).toBe(86_400_000);
  });
});

describe("getBackoffDelay", () => {
  it("returns jittered delay for the first retry", () => {
    // Run many times to verify jitter bounds
    for (let i = 0; i < 100; i++) {
      const delay = getBackoffDelay(0);
      expect(delay).toBeGreaterThanOrEqual(30_000); // 50% of 60s
      expect(delay).toBeLessThanOrEqual(90_000); // 150% of 60s
    }
  });

  it("returns jittered delay for each retry tier", () => {
    const delay = getBackoffDelay(1); // 5 min
    expect(delay).toBeGreaterThanOrEqual(150_000);
    expect(delay).toBeLessThanOrEqual(450_000);
  });

  it("returns -1 when retry count exceeds MAX_RETRIES", () => {
    expect(getBackoffDelay(6)).toBe(-1);
    expect(getBackoffDelay(10)).toBe(-1);
  });
});

describe("classifyFailure", () => {
  it("returns null for transient SMTP codes (4xx)", () => {
    expect(classifyFailure(450, "mailbox full")).toBeNull();
    expect(classifyFailure(451, "temporary failure")).toBeNull();
    expect(classifyFailure(421, "service unavailable")).toBeNull();
  });

  it("returns permanent_invalid for generic 5xx codes (500, 501, 503)", () => {
    expect(classifyFailure(500, "internal server error")).toBe("permanent_invalid");
    expect(classifyFailure(501, "not implemented")).toBe("permanent_invalid");
    expect(classifyFailure(503, "bad sequence of commands")).toBe("permanent_invalid");
  });

  it("returns permanent_invalid for hard bounce (550)", () => {
    expect(classifyFailure(550, "mailbox not found")).toBe("permanent_invalid");
    expect(classifyFailure(551, "user not local")).toBe("permanent_invalid");
    expect(classifyFailure(554, "transaction failed")).toBe("permanent_invalid");
  });

  it("returns permanent_complaint for complaint-containing hard bounce", () => {
    expect(classifyFailure(550, "spam report from ISP")).toBe("permanent_complaint");
    expect(classifyFailure(550, "abuse report received")).toBe("permanent_complaint");
    expect(classifyFailure(550, "ARF feedback")).toBe("permanent_complaint");
  });

  it("returns permanent_suppressed for suppressed-address hard bounce", () => {
    expect(classifyFailure(550, "address suppressed")).toBe("permanent_suppressed");
    expect(classifyFailure(550, "user unsubscribed")).toBe("permanent_suppressed");
    expect(classifyFailure(550, "opt-out confirmed")).toBe("permanent_suppressed");
  });

  it("prioritizes complaint over suppressed over generic hard bounce", () => {
    // If message contains both complaint and suppressed indicators, complaint wins
    expect(classifyFailure(550, "spam report: address suppressed")).toBe("permanent_complaint");
  });

  it("returns null for null SMTP code (no classification)", () => {
    expect(classifyFailure(null, "some error")).toBeNull();
  });
});

describe("isPermanentFailure", () => {
  it("returns true for all permanent classifications", () => {
    expect(isPermanentFailure("permanent_invalid")).toBe(true);
    expect(isPermanentFailure("permanent_complaint")).toBe(true);
    expect(isPermanentFailure("permanent_suppressed")).toBe(true);
  });

  it("returns false for null (transient)", () => {
    expect(isPermanentFailure(null)).toBe(false);
  });
});

describe("getNextRetryAt", () => {
  it("returns a future ISO timestamp", () => {
    const ts = getNextRetryAt(0);
    expect(ts).toBeTruthy();
    expect(new Date(ts!).getTime()).toBeGreaterThan(Date.now() - 1000);
  });

  it("returns null when max retries exceeded", () => {
    expect(getNextRetryAt(MAX_RETRIES)).toBeNull();
    expect(getNextRetryAt(10)).toBeNull();
  });
});
