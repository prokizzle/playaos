import type { Logger } from "@axiomhq/logging";
import { describe, expect, it, vi } from "vitest";

import { createAxiomOnRequestError } from "./instrumentation";

function fakeLogger() {
  return { error: vi.fn(), flush: vi.fn().mockResolvedValue(undefined) } as unknown as Logger & {
    error: ReturnType<typeof vi.fn>;
    flush: ReturnType<typeof vi.fn>;
  };
}

const request = {
  path: "/auth/callback?code=secret-code&next=/admin",
  method: "GET",
  headers: { cookie: "sb-access-token=abc", authorization: "Bearer xyz", "user-agent": "test" },
};
const context = { routerKind: "App Router", routePath: "/auth/callback", routeType: "route" } as const;

describe("createAxiomOnRequestError", () => {
  it("logs the error with route context", async () => {
    const logger = fakeLogger();
    const error = Object.assign(new Error("render failed"), { digest: "123" });

    await createAxiomOnRequestError(logger)(error, request, context);

    expect(logger.error).toHaveBeenCalledWith(
      "render failed",
      expect.objectContaining({
        name: "Error",
        digest: "123",
        method: "GET",
        path: "/auth/callback",
        routerKind: "App Router",
        routePath: "/auth/callback",
        routeType: "route",
      }),
    );
  });

  it("never logs request headers or the query string", async () => {
    const logger = fakeLogger();

    await createAxiomOnRequestError(logger)(new Error("x"), request, context);

    const serialized = JSON.stringify(logger.error.mock.calls[0]);
    expect(serialized).not.toContain("sb-access-token");
    expect(serialized).not.toContain("Bearer");
    expect(serialized).not.toContain("secret-code");
  });

  it("describes non-Error throwables by route", async () => {
    const logger = fakeLogger();

    await createAxiomOnRequestError(logger)("plain string", request, context);

    expect(logger.error).toHaveBeenCalledWith("GET /auth/callback route", expect.any(Object));
  });

  it("never throws when the logger throws", async () => {
    const logger = fakeLogger();
    logger.error.mockImplementation(() => {
      throw new Error("logger down");
    });

    await expect(createAxiomOnRequestError(logger)(new Error("x"), request, context)).resolves.toBeUndefined();
  });
});
