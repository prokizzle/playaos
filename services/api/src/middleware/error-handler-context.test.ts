import type { Context } from "hono";
import { describe, expect, it, vi } from "vitest";

import { getRequestId, readApiKeyContext } from "./error-handler-context";

function createContext(headers: Record<string, string>, variables: Record<string, unknown> = {}): Context {
  return {
    req: { header: (name: string) => headers[name] },
    get: vi.fn((key: string) => variables[key]),
  } as unknown as Context;
}

describe("error-handler context helpers", () => {
  it("prefers requestId context over request headers", () => {
    const ctx = createContext({ "x-request-id": "from-header" }, { requestId: "from-context" });
    expect(getRequestId(ctx)).toBe("from-context");
  });

  it("falls back to request id headers", () => {
    expect(getRequestId(createContext({ "x-request-id": "lower" }))).toBe("lower");
    expect(getRequestId(createContext({ "X-Request-Id": "upper" }))).toBe("upper");
  });

  it("reads API key context", () => {
    const apiKey = { keyId: "key_1", orgId: "org_1", scopes: [], plan: "free" };
    expect(readApiKeyContext(createContext({}, { apiKey }))).toBe(apiKey);
  });
});
