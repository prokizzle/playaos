import { describe, expect, it } from "vitest";

import { ApiClientError, parseError } from "./error.js";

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
