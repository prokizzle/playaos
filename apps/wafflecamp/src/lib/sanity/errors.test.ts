import { describe, expect, it } from "vitest";

import { isSanityUnauthorizedError, isTransientSanityError } from "./errors";

/**
 * The shape undici hands to `@sanity/client` when the CDN connection never opens.
 * Captured from production (WAFFLES-ADMIN-9X) and reproduced locally against a
 * blackhole address — see the PR evidence, `ConnectTimeoutError` is one level down
 * because `fetch` wraps every transport failure in a bare `TypeError: fetch failed`.
 */
const connectTimeoutError = () => {
  const cause = Object.assign(
    new Error("Connect Timeout Error (attempted address: 191uu26y.apicdn.sanity.io:443, timeout: 10000ms)"),
    { name: "ConnectTimeoutError", code: "UND_ERR_CONNECT_TIMEOUT" },
  );
  return Object.assign(new TypeError("fetch failed"), { cause });
};

describe("isTransientSanityError", () => {
  it("classifies the production connect-timeout chain as transient", () => {
    expect(isTransientSanityError(connectTimeoutError())).toBe(true);
  });

  it("leaves a bare fetch failure with no transport detail on its cause loud", () => {
    // `fetch failed` alone says nothing — undici wraps permanent failures the same way.
    expect(isTransientSanityError(new TypeError("fetch failed"))).toBe(false);
  });

  it("classifies a real undici transport failure (closed local port) as transient", async () => {
    // Non-vacuous: the error object comes from the real fetch implementation, not a fixture.
    // Port 1 is on Fetch's blocked-port list and short-circuits before a socket is opened
    // (cause.message === "bad port"), so use a normal high port that refuses the connection.
    const error = await fetch("http://127.0.0.1:59999/").catch((err: unknown) => err);

    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toBe("fetch failed");
    expect((error as { cause?: { code?: string } }).cause?.code).toBe("ECONNREFUSED");
    expect(isTransientSanityError(error)).toBe(true);
  });

  it("leaves a DNS failure wrapped in a bare fetch failed loud", () => {
    const cause = Object.assign(new Error("getaddrinfo ENOTFOUND mistyped.apicdn.sanity.io"), { code: "ENOTFOUND" });
    expect(isTransientSanityError(Object.assign(new TypeError("fetch failed"), { cause }))).toBe(false);
  });

  it("walks the undici cause chain instead of only reading the wrapper", () => {
    const error = connectTimeoutError();

    // The wrapper carries no signal of its own: no code, no transient name.
    expect((error as Error).name).toBe("TypeError");
    expect("code" in error).toBe(false);
    expect(error.cause).toBeDefined();

    // A wrapper whose message is NOT `fetch failed` can only be classified by walking
    // `cause` — this is the arm the production error depends on.
    const wrapper = Object.assign(new TypeError("request failed"), { cause: error.cause });
    expect(isTransientSanityError(wrapper)).toBe(true);
  });

  it.each([
    "ECONNRESET",
    "ECONNREFUSED",
    "ECONNABORTED",
    "EPIPE",
    "ETIMEDOUT",
    "ESOCKETTIMEDOUT",
    "EHOSTUNREACH",
    "ENETDOWN",
    "ENETUNREACH",
    "EAI_AGAIN",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_SOCKET",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
  ])("classifies transport code %s as transient", (code) => {
    expect(isTransientSanityError(Object.assign(new Error("socket failure"), { code }))).toBe(true);
  });

  it.each([
    "ConnectTimeoutError",
    "HeadersTimeoutError",
    "BodyTimeoutError",
    "SocketError",
    "ServerError",
  ])("classifies transport error name %s as transient", (name) => {
    expect(isTransientSanityError(Object.assign(new Error("transport failure"), { name }))).toBe(true);
  });

  it("classifies get-it's own network-error marker as transient", () => {
    expect(
      isTransientSanityError(
        Object.assign(new Error("Network error while attempting to reach"), { isNetworkError: true }),
      ),
    ).toBe(true);
  });

  it("classifies rate limiting and server errors as transient", () => {
    expect(isTransientSanityError(Object.assign(new Error("Too Many Requests"), { statusCode: 429 }))).toBe(true);
    expect(isTransientSanityError(Object.assign(new Error("Internal Server Error"), { statusCode: 500 }))).toBe(true);
    expect(isTransientSanityError(Object.assign(new Error("Bad Gateway"), { status: 503 }))).toBe(true);
  });

  it("treats a real @sanity/client ServerError as transient", () => {
    // Shape of `ServerError` from @sanity/client/dist: top-level statusCode + response.
    const serverError = Object.assign(
      new Error("GET-request to https://191uu26y.apicdn.sanity.io resulted in HTTP 502"),
      {
        name: "ServerError",
        statusCode: 502,
        response: { statusCode: 502 },
      },
    );

    expect(isTransientSanityError(serverError)).toBe(true);
  });

  it("leaves unclassified failures loud", () => {
    expect(isTransientSanityError(new Error("Sanity query failed"))).toBe(false);
    expect(isTransientSanityError(new Error("Network timeout"))).toBe(false);
    expect(isTransientSanityError(Object.assign(new Error("Unable to resolve host"), { code: "ENOTFOUND" }))).toBe(
      false,
    );
    expect(isTransientSanityError(Object.assign(new Error("Bad Request"), { statusCode: 400 }))).toBe(false);
    expect(isTransientSanityError(Object.assign(new Error("Unprocessable"), { status: 422 }))).toBe(false);
  });

  it("handles non-error values without throwing", () => {
    expect(isTransientSanityError(null)).toBe(false);
    expect(isTransientSanityError(undefined)).toBe(false);
    expect(isTransientSanityError("fetch failed")).toBe(false);
    expect(isTransientSanityError({})).toBe(false);
    expect(isTransientSanityError(Object.assign(new Error("x"), { cause: "fetch failed" }))).toBe(false);
  });

  it("stops walking the cause chain at the depth limit", () => {
    // Six nested non-transient causes: the loop must terminate without recursing forever.
    let deep: Error = new Error("deepest");
    for (let depth = 0; depth < 6; depth += 1) {
      deep = Object.assign(new Error(`level ${depth}`), { cause: deep });
    }

    expect(isTransientSanityError(deep)).toBe(false);
  });
});

describe("isSanityUnauthorizedError", () => {
  it("detects unauthorized responses by status code, status field, and message", () => {
    expect(
      isSanityUnauthorizedError(Object.assign(new Error("Unauthorized - Session not found"), { statusCode: 401 })),
    ).toBe(true);
    expect(isSanityUnauthorizedError(Object.assign(new Error("Request failed"), { status: 401 }))).toBe(true);
    expect(isSanityUnauthorizedError(new Error("Session not found"))).toBe(true);
  });

  it("ignores non-Error values and unrelated failures", () => {
    expect(isSanityUnauthorizedError({ statusCode: 401 })).toBe(false);
    expect(isSanityUnauthorizedError(new Error("Sanity query failed"))).toBe(false);
  });
});
