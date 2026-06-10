import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import { logDomainMetrics, logQueueDepth } from "./observability";

const NOW = new Date("2026-06-08T10:00:00.000Z");

describe("logQueueDepth", () => {
  let infoSpy: MockInstance;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("logs structured retry queue depth metrics", () => {
    logQueueDepth({ pending: 7, inProgress: 2, dead: 1, suppressed: 3 });

    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(infoSpy.mock.calls[0][0]))).toEqual({
      event: "email_retry_queue_depth",
      pending: 7,
      in_progress: 2,
      dead: 1,
      suppressed: 3,
      timestamp: "2026-06-08T10:00:00.000Z",
    });
  });
});

describe("logDomainMetrics", () => {
  let infoSpy: MockInstance;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("logs ok, warning, and critical severity based on bounce rate thresholds", () => {
    logDomainMetrics([
      { domain: "ok.example", delivered: 98, bounced: 1, complained: 1, retried: 4, dead: 0 },
      { domain: "warning.example", delivered: 97, bounced: 2, complained: 1, retried: 6, dead: 1 },
      { domain: "critical.example", delivered: 94, bounced: 5, complained: 1, retried: 9, dead: 2 },
    ]);

    const logs = infoSpy.mock.calls.map(([payload]) => JSON.parse(String(payload)));

    expect(logs).toEqual([
      expect.objectContaining({
        event: "email_retry_domain_metrics",
        domain: "ok.example",
        bounce_rate: 2,
        severity: "ok",
        timestamp: "2026-06-08T10:00:00.000Z",
      }),
      expect.objectContaining({
        event: "email_retry_domain_metrics",
        domain: "warning.example",
        bounce_rate: 3,
        severity: "warning",
        timestamp: "2026-06-08T10:00:00.000Z",
      }),
      expect.objectContaining({
        event: "email_retry_domain_metrics",
        domain: "critical.example",
        bounce_rate: 6,
        severity: "critical",
        timestamp: "2026-06-08T10:00:00.000Z",
      }),
    ]);
  });

  it("treats exactly 5% bounce rate as warning, not critical", () => {
    logDomainMetrics([{ domain: "boundary.example", delivered: 95, bounced: 4, complained: 1, retried: 0, dead: 0 }]);

    expect(JSON.parse(String(infoSpy.mock.calls[0][0]))).toEqual(
      expect.objectContaining({
        domain: "boundary.example",
        bounce_rate: 5,
        severity: "warning",
      }),
    );
  });

  it("does not log domains with no delivery outcomes", () => {
    logDomainMetrics([{ domain: "empty.example", delivered: 0, bounced: 0, complained: 0, retried: 2, dead: 1 }]);

    expect(infoSpy).not.toHaveBeenCalled();
  });
});
