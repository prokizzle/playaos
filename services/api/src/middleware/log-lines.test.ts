import { describe, expect, it } from "vitest";

import { buildRequestLogLine, buildSlowRequestLogLine } from "./log-lines";

describe("buildRequestLogLine", () => {
  it("builds info log lines for successful responses", () => {
    expect(
      buildRequestLogLine({
        timestamp: "2026-06-13T00:00:00.000Z",
        method: "GET",
        path: "/api/v1/things",
        status: 200,
        durationMs: 12,
        requestId: "req_123",
      }),
    ).toEqual({
      level: "info",
      timestamp: "2026-06-13T00:00:00.000Z",
      method: "GET",
      path: "/api/v1/things",
      status: 200,
      duration_ms: 12,
      requestId: "req_123",
    });
  });

  it("builds warn log lines with API key context for error responses", () => {
    expect(
      buildRequestLogLine({
        timestamp: "2026-06-13T00:00:00.000Z",
        method: "POST",
        path: "/api/v1/members",
        status: 429,
        durationMs: 45,
        requestId: undefined,
        orgId: "org_123",
        keyId: "key_456",
      }),
    ).toMatchObject({
      level: "warn",
      status: 429,
      orgId: "org_123",
      keyId: "key_456",
    });
  });
});

describe("buildSlowRequestLogLine", () => {
  it("projects a request log line into a slow-request event", () => {
    const line = buildRequestLogLine({
      timestamp: "2026-06-13T00:00:00.000Z",
      method: "GET",
      path: "/slow",
      status: 200,
      durationMs: 1050,
      requestId: "req_slow",
      orgId: "org_123",
    });

    expect(buildSlowRequestLogLine(line)).toEqual({
      ...line,
      level: "warn",
      event: "slow_request",
    });
  });
});
