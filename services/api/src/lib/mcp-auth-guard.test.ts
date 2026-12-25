import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCaptureMessage, mockLoggerWarn } = vi.hoisted(() => ({
  mockCaptureMessage: vi.fn(),
  mockLoggerWarn: vi.fn(),
}));

vi.mock("./sentry", () => ({ captureMessage: mockCaptureMessage }));
vi.mock("./logger", () => ({ logger: { warn: mockLoggerWarn, error: vi.fn(), info: vi.fn() } }));

import { createApiKeyAuthThrottle } from "../middleware/api-key-auth-throttle";
import { checkMcpAuthThrottle, recordMcpAuthOutcome } from "./mcp-auth-guard";

const IP = "203.0.113.9";
const PK_BAD = `pk_user_${"b".repeat(64)}`;
const PK_GOOD = `pk_user_${"a".repeat(64)}`;
const JWT = "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln";

function req(authorization?: string, ip = IP): Request {
  const headers: Record<string, string> = { "x-real-ip": ip };
  if (authorization) headers.Authorization = authorization;
  return new Request("https://api.test/mcp", { method: "POST", headers });
}

function throttle() {
  return createApiKeyAuthThrottle({ maxFailures: 3, maxKeyFailures: 5 });
}

beforeEach(() => {
  mockCaptureMessage.mockReset();
  mockLoggerWarn.mockReset();
});

describe("MCP failed-auth throttle", () => {
  it("never counts or refuses requests without a credential (OAuth discovery)", () => {
    const t = throttle();
    for (let i = 0; i < 10; i++) recordMcpAuthOutcome(req(), 401, t);
    expect(checkMcpAuthThrottle(req(), t)).toBeNull();
    expect(mockLoggerWarn).not.toHaveBeenCalled();
  });

  it("logs JWT failures but does not count them (expired OAuth tokens are routine)", () => {
    const t = throttle();
    for (let i = 0; i < 10; i++) recordMcpAuthOutcome(req(`Bearer ${JWT}`), 401, t);
    expect(mockLoggerWarn).toHaveBeenCalledWith(expect.objectContaining({ event: "mcp_auth_failed", reason: "jwt" }));
    expect(checkMcpAuthThrottle(req(`Bearer ${JWT}`), t)).toBeNull();
    expect(checkMcpAuthThrottle(req("Bearer junk"), t)).toBeNull();
  });

  it("refuses garbage credentials after the first threshold, with Retry-After", () => {
    const t = throttle();
    for (let i = 0; i < 3; i++) recordMcpAuthOutcome(req("x"), 401, t);
    const refused = checkMcpAuthThrottle(req("x"), t);
    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers.get("Retry-After"))).toBeGreaterThan(0);
    // A JWT from that IP is still verified.
    expect(checkMcpAuthThrottle(req(`Bearer ${JWT}`), t)).toBeNull();
  });

  it("refuses unknown pk_user_ keys after the well-formed threshold, but not a key seen succeed", () => {
    const t = throttle();
    recordMcpAuthOutcome(req(`Bearer ${PK_GOOD}`), 200, t);
    for (let i = 0; i < 5; i++) recordMcpAuthOutcome(req(`Bearer ${PK_BAD}`), 401, t);
    expect(checkMcpAuthThrottle(req(`Bearer ${PK_BAD}`), t)?.status).toBe(429);
    expect(checkMcpAuthThrottle(req(`Bearer ${PK_GOOD}`), t)).toBeNull();
  });

  it("reports the trip once to Sentry under the API throttle's fingerprint, tagged surface mcp", () => {
    const t = throttle();
    for (let i = 0; i < 4; i++) recordMcpAuthOutcome(req("x"), 401, t);
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledWith(
      "api_key_auth_throttled",
      expect.objectContaining({
        fingerprint: ["api-key-auth-throttled"],
        tags: { area: "auth_throttle", surface: "mcp" },
        extra: expect.objectContaining({ ip: IP, scope: "credentials" }),
      }),
    );
    // The token is never logged or reported.
    expect(JSON.stringify([mockLoggerWarn.mock.calls, mockCaptureMessage.mock.calls])).not.toContain(PK_BAD);
  });
});
