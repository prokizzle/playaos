import { describe, expect, expectTypeOf, it } from "vitest";

import {
  ApiClientError,
  ApiErrorCode,
  type EventReadOnlyApiError,
  isEventFullError,
  isEventReadOnlyError,
  parseError,
} from "./error.js";

describe("ApiClientError", () => {
  it("sets name, status, code, and message", () => {
    const err = new ApiClientError(502, "UPSTREAM", "bad gateway");
    expect(err.name).toBe("ApiClientError");
    expect(err.status).toBe(502);
    expect(err.code).toBe("UPSTREAM");
    expect(err.message).toBe("bad gateway");
  });

  it("carries an optional retryAfter (seconds)", () => {
    const err = new ApiClientError(429, "RATE_LIMITED", "slow down", 30);
    expect(err.retryAfter).toBe(30);
  });

  it("leaves retryAfter undefined when omitted", () => {
    const err = new ApiClientError(500, "OOPS", "server error");
    expect(err.retryAfter).toBeUndefined();
  });
});

describe("parseError", () => {
  it("parses JSON body with error and code", async () => {
    const res = new Response(JSON.stringify({ error: "nope", code: "E1" }), { status: 400, statusText: "Bad" });
    const err = await parseError(res);
    expect(err).toBeInstanceOf(ApiClientError);
    expect(err.status).toBe(400);
    expect(err.code).toBe("E1");
    expect(err.message).toBe("nope");
    expect(err.details).toBeUndefined();
  });

  it("carries the body's details, e.g. a 409 EVENT_REQUIRED's candidates (playa-0i3qp.11.83)", async () => {
    const details = { candidates: [{ id: "event-1", name: "Burn 2041", startDate: "2041-08-30", endDate: null }] };
    const res = new Response(JSON.stringify({ error: "Pick an event", code: "EVENT_REQUIRED", details }), {
      status: 409,
    });
    const err = await parseError(res);
    expect(err.code).toBe(ApiErrorCode.EVENT_REQUIRED);
    expect(err.details).toEqual(details);
  });

  it("falls back to UNKNOWN and statusText when JSON fields missing", async () => {
    const res = new Response(JSON.stringify({}), { status: 503, statusText: "Service Unavailable" });
    const err = await parseError(res);
    expect(err.code).toBe("UNKNOWN");
    expect(err.message).toBe("Service Unavailable");
  });

  it("falls back when JSON is invalid, still carrying retryAfter from the header", async () => {
    const res = new Response("not json", {
      status: 503,
      statusText: "Service Unavailable",
      headers: { "Retry-After": "12" },
    });
    const err = await parseError(res);
    expect(err.code).toBe("UNKNOWN");
    expect(err.message).toBe("Service Unavailable");
    expect(err.status).toBe(503);
    // retryAfter is parsed before the JSON try/catch, so the non-JSON fallback path keeps it.
    expect(err.retryAfter).toBe(12);
  });

  it("parses a numeric Retry-After header into retryAfter seconds", async () => {
    const res = new Response(JSON.stringify({ error: "slow down", code: "RATE_LIMITED" }), {
      status: 429,
      statusText: "Too Many Requests",
      headers: { "Retry-After": "45" },
    });
    const err = await parseError(res);
    expect(err.status).toBe(429);
    expect(err.retryAfter).toBe(45);
  });

  it("leaves retryAfter undefined when the Retry-After header is absent", async () => {
    const res = new Response(JSON.stringify({ error: "nope", code: "E1" }), { status: 400 });
    const err = await parseError(res);
    expect(err.retryAfter).toBeUndefined();
  });

  it("populates retryAfter for any status carrying a numeric Retry-After (e.g. 503)", async () => {
    const res = new Response(JSON.stringify({ error: "unavailable", code: "UNAVAILABLE" }), {
      status: 503,
      headers: { "Retry-After": "10" },
    });
    const err = await parseError(res);
    expect(err.status).toBe(503);
    expect(err.retryAfter).toBe(10);
  });

  it("ignores a non-numeric Retry-After header (HTTP-date form)", async () => {
    const res = new Response(JSON.stringify({ error: "slow down", code: "RATE_LIMITED" }), {
      status: 429,
      headers: { "Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT" },
    });
    const err = await parseError(res);
    expect(err.retryAfter).toBeUndefined();
  });
});

describe("isEventReadOnlyError", () => {
  it("narrows to the read-only subtype and leaves other ApiClientErrors usable (type-level)", () => {
    // Arrange
    const err: ApiClientError = new ApiClientError(403, "FORBIDDEN", "Permission denied");

    // Act + Assert: tsc checks these; an `err is ApiClientError` predicate would make the else branch `never`.
    if (isEventReadOnlyError(err)) {
      expectTypeOf(err).toEqualTypeOf<EventReadOnlyApiError>();
      expectTypeOf(err.status).toEqualTypeOf<403>();
      expectTypeOf(err.code).toEqualTypeOf<"EVENT_READ_ONLY" | "event_read_only">();
    } else {
      expectTypeOf(err).toEqualTypeOf<ApiClientError>();
      expectTypeOf(err.code).toEqualTypeOf<string>();
      expectTypeOf(err.status).toEqualTypeOf<number>();
      expect(err.code).toBe("FORBIDDEN");
    }
  });

  it("matches a 403 EVENT_READ_ONLY", () => {
    expect(isEventReadOnlyError(new ApiClientError(403, ApiErrorCode.EVENT_READ_ONLY, "archived"))).toBe(true);
  });

  it("matches the embed spelling event_read_only", () => {
    expect(isEventReadOnlyError(new ApiClientError(403, "event_read_only", "archived"))).toBe(true);
  });

  it("does not match a plain 403 FORBIDDEN", () => {
    expect(isEventReadOnlyError(new ApiClientError(403, "FORBIDDEN", "Permission denied"))).toBe(false);
  });

  it("does not match the code on another status", () => {
    expect(isEventReadOnlyError(new ApiClientError(409, ApiErrorCode.EVENT_READ_ONLY, "odd"))).toBe(false);
  });

  it("does not match a non-ApiClientError", () => {
    expect(isEventReadOnlyError(Object.assign(new Error("x"), { status: 403, code: "EVENT_READ_ONLY" }))).toBe(false);
  });

  // playa-0i3qp.11.59
  it("isEventFullError matches 409 EVENT_FULL and embed's event_full, not a plain CONFLICT", () => {
    expect(isEventFullError(new ApiClientError(409, ApiErrorCode.EVENT_FULL, "full"))).toBe(true);
    expect(isEventFullError(new ApiClientError(409, "event_full", "full"))).toBe(true);
    expect(isEventFullError(new ApiClientError(409, "CONFLICT", "changed"))).toBe(false);
    expect(isEventFullError(new ApiClientError(403, ApiErrorCode.EVENT_FULL, "odd"))).toBe(false);
  });

  it("matches what parseError builds from a read-only response", async () => {
    // Arrange
    const res = new Response(
      JSON.stringify({ error: "This event is archived and read-only", code: "EVENT_READ_ONLY" }),
      { status: 403 },
    );

    // Act
    const err = await parseError(res);

    // Assert
    expect(isEventReadOnlyError(err)).toBe(true);
    expect(err.message).toBe("This event is archived and read-only");
  });
});
