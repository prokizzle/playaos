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

  it("falls back when JSON is invalid", async () => {
    const res = new Response("not json", { status: 502, statusText: "Bad Gateway" });
    const err = await parseError(res);
    expect(err.code).toBe("UNKNOWN");
    expect(err.message).toBe("Bad Gateway");
    expect(err.status).toBe(502);
  });
});
