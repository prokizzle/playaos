import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ValidationError } from "../lib/errors.js";
import { errorHandler } from "./error-handler.js";

type ErrorHandlerContext = Parameters<typeof errorHandler>[1];

function createContext(headers: Record<string, string> = {}): ErrorHandlerContext {
  return {
    req: {
      path: "/api/v1/profiles",
      method: "POST",
      header: (name: string) => headers[name.toLowerCase()],
    },
    header: vi.fn(),
    json: vi.fn((body: unknown, status: number) => new Response(JSON.stringify(body), { status })),
  } as unknown as ErrorHandlerContext;
}

function stringifyLogCalls(spy: ReturnType<typeof vi.spyOn>) {
  return JSON.stringify(spy.mock.calls);
}

describe("errorHandler", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("redacts production logs to request metadata only", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const error = new Error("duplicate email member@example.com password=super-secret");
    error.stack = "Error: password=super-secret\n    at query ($1 = member@example.com)";

    const response = await errorHandler(
      error,
      createContext({
        authorization: "Bearer secret-token",
        "x-request-id": "req_123",
      }),
    );

    expect(response.status).toBe(500);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith("[API Error]", {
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

  it("keeps development error diagnostics", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const error = new Error("duplicate email member@example.com password=super-secret");
    error.stack = "Error: duplicate email member@example.com password=super-secret";

    const response = await errorHandler(error, createContext());

    expect(response.status).toBe(500);
    expect(consoleError).toHaveBeenCalledWith(`[API Error] ${error.message}`, {
      method: "POST",
      name: "Error",
      path: "/api/v1/profiles",
      stack: error.stack,
    });
  });

  it("logs sanitized production metadata for known API errors", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const error = new ValidationError("Invalid password token", {
      password: "super-secret",
      token: "secret-token",
    });

    const response = await errorHandler(error, createContext({ "x-request-id": "req_456" }));

    expect(response.status).toBe(400);
    expect(consoleError).toHaveBeenCalledWith("[API Error]", {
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
});
