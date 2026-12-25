import type { ContextVariableMap } from "hono";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../types/hono-env";
import { requestLogger, SLOW_REQUEST_THRESHOLD_MS } from "./logging";
import { requestId } from "./request-id";

// Debug probe — this triple-checks the augmentation is visible to TS.
// If the augmentation isn't merged, `T` is `never` and the literal "apiKey"
// fails to assign, which surfaces at typecheck time as an exact diagnostic.
type _CtxKeys = keyof ContextVariableMap;
const _typeProbe: _CtxKeys = "apiKey";
void _typeProbe;

interface ParsedLine {
  level: string;
  timestamp: string;
  method: string;
  path: string;
  status: number;
  duration_ms: number;
  requestId?: string;
  orgId?: string;
  keyId?: string;
  event?: string;
}

function parseJsonLine(call: unknown[]): ParsedLine {
  expect(call).toHaveLength(1);
  return JSON.parse(String(call[0])) as ParsedLine;
}

describe("requestLogger middleware", () => {
  let consoleLog: ReturnType<typeof vi.spyOn>;
  let consoleWarn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("emits one JSON log line per request with the expected shape", async () => {
    const app = new Hono();
    app.use("*", requestId());
    app.use("*", requestLogger());
    app.get("/api/v1/things", (c) => c.json({ ok: true }));

    const res = await app.request("/api/v1/things", { headers: { "x-request-id": "req_log_test" } });

    expect(res.status).toBe(200);
    expect(consoleLog).toHaveBeenCalledTimes(1);

    const line = parseJsonLine(consoleLog.mock.calls[0]);
    expect(line.level).toBe("info");
    expect(line.method).toBe("GET");
    expect(line.path).toBe("/api/v1/things");
    expect(line.status).toBe(200);
    expect(typeof line.duration_ms).toBe("number");
    expect(line.duration_ms).toBeGreaterThanOrEqual(0);
    expect(line.requestId).toBe("req_log_test");
    expect(line.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // No apiKey on this request → orgId/keyId omitted from the line.
    expect(line.orgId).toBeUndefined();
    expect(line.keyId).toBeUndefined();
  });

  it("flips level to warn for 4xx responses", async () => {
    const app = new Hono();
    app.use("*", requestId());
    app.use("*", requestLogger());
    app.get("/missing", (c) => c.json({ error: "nope" }, 404));

    await app.request("/missing");

    const line = parseJsonLine(consoleLog.mock.calls[0]);
    expect(line.level).toBe("warn");
    expect(line.status).toBe(404);
  });

  it("includes orgId + keyId from c.get('apiKey') when an API key was resolved", async () => {
    // Hono's c.set/c.get overloads use `keyof E['Variables']` first; with an
    // empty default that's `never`, so we explicitly seed the Variables
    // generic with our augmented ContextVariableMap.
    const app = new Hono<{ Variables: ContextVariableMap }>();
    app.use("*", requestId());
    app.use("*", async (c, next) => {
      c.set("apiKey", {
        keyId: "key_123",
        orgId: "org_456",
        scopes: ["members:read"],
        rateLimitPerMinute: null,
      });
      await next();
    });
    app.use("*", requestLogger());
    app.get("/", (c) => c.json({ ok: true }));

    await app.request("/");

    const line = parseJsonLine(consoleLog.mock.calls[0]);
    expect(line.orgId).toBe("org_456");
    expect(line.keyId).toBe("key_123");
  });

  it("emits an additional slow_request warn line when duration exceeds threshold", async () => {
    const app = new Hono();
    app.use("*", requestId());
    app.use("*", requestLogger());

    // Force Date.now to advance past the threshold during next().
    const realDateNow = Date.now;
    let call = 0;
    const sequence = [1000, 1000 + SLOW_REQUEST_THRESHOLD_MS + 50, 1000 + SLOW_REQUEST_THRESHOLD_MS + 50];
    vi.spyOn(Date, "now").mockImplementation(() => {
      const v = sequence[Math.min(call, sequence.length - 1)] ?? realDateNow();
      call += 1;
      return v;
    });

    app.get("/slow", (c) => c.json({ ok: true }));

    await app.request("/slow");

    expect(consoleLog).toHaveBeenCalledTimes(1);
    expect(consoleWarn).toHaveBeenCalledTimes(1);

    const slow = parseJsonLine(consoleWarn.mock.calls[0]);
    expect(slow.event).toBe("slow_request");
    expect(slow.level).toBe("warn");
    expect(slow.path).toBe("/slow");
    expect(slow.duration_ms).toBeGreaterThan(SLOW_REQUEST_THRESHOLD_MS);
  });
});
