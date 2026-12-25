import { beforeEach, describe, expect, it, vi } from "vitest";

const { captureRequestErrorMock, axiomOnRequestErrorMock } = vi.hoisted(() => ({
  captureRequestErrorMock: vi.fn(),
  axiomOnRequestErrorMock: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({ captureRequestError: captureRequestErrorMock }));
vi.mock("@/lib/axiom/instrumentation", () => ({ axiomOnRequestError: axiomOnRequestErrorMock }));

const { onRequestError } = await import("./instrumentation");

const request = { path: "/x", method: "GET", headers: {} };
const context = { routerKind: "App Router", routePath: "/x", routeType: "render" } as const;

describe("apps/wafflecamp instrumentation onRequestError", () => {
  beforeEach(() => {
    captureRequestErrorMock.mockReset();
    axiomOnRequestErrorMock.mockReset();
  });

  it("reports to Axiom and Sentry", () => {
    const error = new Error("render failed");

    onRequestError(error, request, context);

    expect(axiomOnRequestErrorMock).toHaveBeenCalledWith(error, request, context);
    expect(captureRequestErrorMock).toHaveBeenCalledWith(error, request, context);
  });

  it("still reports to Sentry when the Axiom hook throws", () => {
    axiomOnRequestErrorMock.mockImplementation(() => {
      throw new Error("axiom broke its contract");
    });

    onRequestError(new Error("render failed"), request, context);

    expect(captureRequestErrorMock).toHaveBeenCalledTimes(1);
  });
});
