import { LOCK_CONFLICT_MESSAGE } from "@playa-os/portal-infra/db/errors";
import {
  EventFullError as DomainEventFullError,
  EventReadOnlyError as DomainEventReadOnlyError,
  ForbiddenError,
} from "@playa-os/portal-infra/errors";
import { HTTPException } from "hono/http-exception";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EventReadOnlyError, EventRequiredError, TooManyRequestsError, ValidationError } from "../lib/errors";
import { captureException } from "../lib/sentry";
import { errorHandler } from "./error-handler";

vi.mock("../lib/sentry.js", () => ({
  captureException: vi.fn(),
}));

type ErrorHandlerContext = Parameters<typeof errorHandler>[1];

interface CreateContextOptions {
  headers?: Record<string, string>;
  variables?: Record<string, unknown>;
  path?: string;
}

function createContext({
  headers = {},
  variables = {},
  path = "/api/v1/profiles",
}: CreateContextOptions = {}): ErrorHandlerContext {
  return {
    req: {
      path,
      method: "POST",
      header: (name: string) => headers[name.toLowerCase()],
    },
    header: vi.fn(),
    json: vi.fn((body: unknown, status: number) => new Response(JSON.stringify(body), { status })),
    get: vi.fn((key: string) => variables[key]),
  } as unknown as ErrorHandlerContext;
}

function stringifyLogCalls(spy: ReturnType<typeof vi.spyOn>) {
  return JSON.stringify(spy.mock.calls);
}

function parseJsonLogLine(spy: ReturnType<typeof vi.spyOn>) {
  if (spy.mock.calls.length !== 1) {
    throw new Error(`expected exactly one log line, got ${spy.mock.calls.length}`);
  }
  const arg = spy.mock.calls[0]?.[0];
  if (typeof arg !== "string") {
    throw new Error(`expected a JSON-string log line, got ${typeof arg}`);
  }
  return JSON.parse(arg) as Record<string, unknown>;
}

describe("errorHandler", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  let consoleWarn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(captureException).mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("redacts production logs to request metadata only (VERCEL_ENV=production)", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const error = new Error("duplicate email member@example.com password=super-secret");
    error.stack = "Error: password=super-secret\n    at query ($1 = member@example.com)";

    const response = await errorHandler(
      error,
      createContext({
        headers: { authorization: "Bearer secret-token" },
        variables: { requestId: "req_123" },
      }),
    );

    expect(response.status).toBe(500);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(parseJsonLogLine(consoleError)).toMatchObject({
      level: "error",
      event: "api_error",
      errorClass: "Error",
      errorCode: "UNKNOWN",
      method: "POST",
      path: "/api/v1/profiles",
      requestId: "req_123",
      status: 500,
    });

    const serialized = stringifyLogCalls(consoleError);
    expect(serialized).not.toContain("super-secret");
    expect(serialized).not.toContain("member@example.com");
    expect(serialized).not.toContain("secret-token");
    expect(serialized).not.toContain("stack");
  });

  it("treats NODE_ENV=production without VERCEL_ENV=production as non-prod (preview deploys keep diagnostics)", async () => {
    // Vercel sets NODE_ENV=production for BOTH preview and production deploys.
    // Switching the redact check to VERCEL_ENV means preview deploys behave
    // like dev — full diagnostics — which matches debug intent.
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    const error = new Error("preview-only diagnostic");
    error.stack = "Error: preview-only diagnostic";

    await errorHandler(error, createContext());

    expect(parseJsonLogLine(consoleError)).toMatchObject({
      level: "error",
      event: "api_error",
      method: "POST",
      name: "Error",
      path: "/api/v1/profiles",
      message: error.message,
      stack: error.stack,
    });
  });

  it("keeps development error diagnostics", async () => {
    vi.stubEnv("VERCEL_ENV", "development");
    const error = new Error("duplicate email member@example.com password=super-secret");
    error.stack = "Error: duplicate email member@example.com password=super-secret";

    const response = await errorHandler(error, createContext());

    expect(response.status).toBe(500);
    expect(parseJsonLogLine(consoleError)).toMatchObject({
      level: "error",
      event: "api_error",
      method: "POST",
      name: "Error",
      path: "/api/v1/profiles",
      message: error.message,
      stack: error.stack,
    });
  });

  it("logs sanitized production metadata for known API errors", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const error = new ValidationError("Invalid password token", {
      password: "super-secret",
      token: "secret-token",
    });

    const response = await errorHandler(error, createContext({ variables: { requestId: "req_456" } }));

    expect(response.status).toBe(400);
    expect(parseJsonLogLine(consoleError)).toMatchObject({
      level: "error",
      event: "api_error",
      errorClass: "ApiError",
      errorCode: "VALIDATION",
      method: "POST",
      path: "/api/v1/profiles",
      requestId: "req_456",
      status: 400,
    });

    const serialized = stringifyLogCalls(consoleError);
    expect(serialized).not.toContain("Invalid password token");
    expect(serialized).not.toContain("super-secret");
    expect(serialized).not.toContain("secret-token");
  });

  it("forwards unknown errors to Sentry but skips known ApiErrors", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const unknownErr = new Error("kaboom");
    const knownErr = new ValidationError("nope");

    await errorHandler(unknownErr, createContext({ variables: { requestId: "req_unk" } }));
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      unknownErr,
      expect.objectContaining({ requestId: "req_unk", method: "POST", path: "/api/v1/profiles" }),
    );

    vi.mocked(captureException).mockClear();
    await errorHandler(knownErr, createContext({ variables: { requestId: "req_known" } }));
    expect(captureException).not.toHaveBeenCalled();
  });

  it.each([
    [400, "Malformed JSON in request body"],
    [415, "Unsupported Media Type"],
  ])("reports a request-body HTTPException %i as a 400 VALIDATION, not to Sentry", async (status, message) => {
    const response = await errorHandler(
      new HTTPException(status as 400 | 415, { message }),
      createContext({ variables: { requestId: "req_body" } }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message, code: "VALIDATION" });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("still treats other HTTPExceptions as unknown 500s", async () => {
    const response = await errorHandler(new HTTPException(503, { message: "down" }), createContext());

    expect(response.status).toBe(500);
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("emits a structured rate_limit_hit warn line on TooManyRequestsError", async () => {
    const err = new TooManyRequestsError(42);
    const ctx = createContext({
      variables: {
        requestId: "req_rl",
        apiKey: { keyId: "key_x", orgId: "org_y", scopes: [], plan: "free" },
      },
    });

    const response = await errorHandler(err, ctx);

    expect(response.status).toBe(429);
    expect(consoleWarn).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(consoleWarn.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(line.event).toBe("rate_limit_hit");
    expect(line.level).toBe("warn");
    expect(line.requestId).toBe("req_rl");
    expect(line.orgId).toBe("org_y");
    expect(line.keyId).toBe("key_x");
    expect(line.retryAfterSeconds).toBe(42);
  });

  describe("archived-event writes (ADR-128/132, playa-0i3qp.11.2.33/.34)", () => {
    const EVENT_ID = "11111111-1111-4111-8111-111111111111";
    const ctx = (path?: string) =>
      createContext({
        path,
        variables: {
          requestId: "req_ro",
          apiKey: { keyId: "key_x", orgId: "org_y", scopes: [], plan: "free" },
        },
      });

    it("maps the domain EventReadOnlyError to 403 EVENT_READ_ONLY with its event id, a warn line and no Sentry", async () => {
      // Act
      const response = await errorHandler(new DomainEventReadOnlyError(EVENT_ID), ctx());

      // Assert
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: "This event is archived and read-only",
        code: "EVENT_READ_ONLY",
        details: { eventId: EVENT_ID },
      });
      expect(captureException).not.toHaveBeenCalled();
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      const line = JSON.parse(String(consoleWarn.mock.calls[0]?.[0])) as Record<string, unknown>;
      expect(line).toMatchObject({
        level: "warn",
        event: "event_read_only",
        requestId: "req_ro",
        orgId: "org_y",
        keyId: "key_x",
      });
    });

    it("maps the domain EventFullError to 409 EVENT_FULL with its seat counts and no Sentry (playa-0i3qp.11.59)", async () => {
      const details = { eventId: EVENT_ID, confirmed: 40, capacity: 40 };

      const response = await errorHandler(new DomainEventFullError(details), ctx());

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: DomainEventFullError.MESSAGE, code: "EVENT_FULL", details });
      expect(captureException).not.toHaveBeenCalled();
    });

    it("omits details when the domain error has no event id", async () => {
      const response = await errorHandler(new DomainEventReadOnlyError(), ctx());

      expect(await response.json()).toEqual({ error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
    });

    it("matches by code when instanceof fails, as with a second copy of portal-infra", async () => {
      // Arrange
      const lookalike = Object.assign(new Error(EventReadOnlyError.MESSAGE), {
        code: "EVENT_READ_ONLY",
        extra: { eventId: EVENT_ID },
      });

      // Act
      const response = await errorHandler(lookalike, ctx());

      // Assert
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT_ID } });
      expect(captureException).not.toHaveBeenCalled();
    });

    it("logs a route-thrown API EventReadOnlyError once and keeps its message", async () => {
      const response = await errorHandler(
        new EventReadOnlyError("This event is archived and its shifts are read-only"),
        ctx(),
      );

      expect(await response.json()).toEqual({
        error: "This event is archived and its shifts are read-only",
        code: "EVENT_READ_ONLY",
      });
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(captureException).not.toHaveBeenCalled();
    });

    it("spells the code event_read_only on the embed surface", async () => {
      const response = await errorHandler(
        new EventReadOnlyError("This event is archived and its shifts are read-only"),
        ctx("/api/embed/v1/shifts/signup"),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: "This event is archived and its shifts are read-only",
        code: "event_read_only",
      });
    });

    it("leaves every other embed code as sent", async () => {
      const response = await errorHandler(new EventRequiredError(2027, []), ctx("/api/embed/v1/dues"));

      expect(await response.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    });

    it.each([
      ["40P01", "deadlock"],
      ["40001", "serialization failure"],
    ])("maps a wrapped %s (%s) to 409 CONFLICT with the shared copy, a warn line and no Sentry", async (code) => {
      const aborted = Object.assign(new Error("Failed query: update ..."), { cause: { code } });

      const response = await errorHandler(aborted, ctx());

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: LOCK_CONFLICT_MESSAGE, code: "CONFLICT" });
      expect(captureException).not.toHaveBeenCalled();
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      const line = JSON.parse(String(consoleWarn.mock.calls[0]?.[0])) as Record<string, unknown>;
      expect(line).toMatchObject({ level: "warn", event: "lock_conflict", requestId: "req_ro", orgId: "org_y" });
    });

    it("leaves every other domain ForbiddenError unmapped", async () => {
      const response = await errorHandler(new ForbiddenError("nope"), ctx());

      expect(response.status).toBe(500);
      expect(captureException).toHaveBeenCalledTimes(1);
      expect(consoleWarn).not.toHaveBeenCalled();
    });
  });
});
