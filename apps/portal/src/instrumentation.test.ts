import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock Sentry before importing the instrumentation module so we can observe exactly which
// request errors are forwarded without talking to Sentry.
const captureRequestErrorMock = vi.fn();

vi.mock("@sentry/nextjs", () => ({
  captureRequestError: captureRequestErrorMock,
}));

const axiomOnRequestErrorMock = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-infra/axiom/instrumentation", () => ({
  axiomOnRequestError: axiomOnRequestErrorMock,
}));

type OnRequestError = typeof import("./instrumentation").onRequestError;

async function getOnRequestError(): Promise<OnRequestError> {
  const { onRequestError } = await import("./instrumentation");
  return onRequestError;
}

async function callOnRequestError(error: Error): Promise<void> {
  const onRequestError = await getOnRequestError();
  onRequestError(error, {} as never, {} as never);
}

function nextError(message: string, nextCode?: string): Error {
  const error = new Error(message);
  if (nextCode) {
    // Next.js attaches this non-enumerable property to its own framework errors.
    Object.defineProperty(error, "__NEXT_ERROR_CODE", {
      value: nextCode,
      enumerable: false,
      configurable: true,
    });
  }
  return error;
}

/** The exact error Next.js throws from its App Router action handler (error code E975). */
function unrecognizedServerActionError(): Error {
  return nextError(
    "Failed to find Server Action. This request might be from an older or newer deployment.\nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action",
    "E975",
  );
}

describe("apps/portal instrumentation onRequestError filters", () => {
  beforeEach(() => {
    captureRequestErrorMock.mockReset();
    axiomOnRequestErrorMock.mockReset();
  });

  it("drops the unrecognized Server Action POST error (E975) instead of reporting it", async () => {
    await callOnRequestError(unrecognizedServerActionError());

    expect(captureRequestErrorMock).not.toHaveBeenCalled();
  });

  it("drops the unrecognized Server Action POST error when only the Next error code is present", async () => {
    // Message deliberately does NOT start with the reported prefix, so this exercises the
    // `__NEXT_ERROR_CODE` fallback on its own rather than short-circuiting on the message check.
    await callOnRequestError(nextError("Server action request could not be resolved", "E975"));

    expect(captureRequestErrorMock).not.toHaveBeenCalled();
  });

  it("still reports other errors raised by the same action handler", async () => {
    const invalidActionRequest = nextError("Invalid Server Actions request.", "E80");
    await callOnRequestError(invalidActionRequest);

    expect(captureRequestErrorMock).toHaveBeenCalledTimes(1);
    expect(captureRequestErrorMock.mock.calls[0][0]).toBe(invalidActionRequest);
  });

  it("still reports a Next.js error whose message mentions a missing action later in the text", async () => {
    const unrelated = nextError("TypeError: Failed to find Server Action handler crashed", "E999");
    await callOnRequestError(unrelated);

    expect(captureRequestErrorMock).toHaveBeenCalledTimes(1);
    expect(captureRequestErrorMock.mock.calls[0][0]).toBe(unrelated);
  });

  it("still reports non-Error values passed to the hook", async () => {
    const onRequestError = await getOnRequestError();
    onRequestError("plain string" as never, {} as never, {} as never);

    expect(captureRequestErrorMock).toHaveBeenCalledTimes(1);
  });

  it("reports the same errors to Axiom as to Sentry", async () => {
    const error = nextError("render failed");
    const onRequestError = await getOnRequestError();
    const request = { path: "/admin", method: "GET", headers: {} };
    const context = { routerKind: "App Router", routePath: "/admin", routeType: "render" } as const;
    onRequestError(error, request, context);

    expect(axiomOnRequestErrorMock).toHaveBeenCalledWith(error, request, context);
  });

  it("does not send the filtered E975 noise to Axiom either", async () => {
    await callOnRequestError(unrecognizedServerActionError());

    expect(axiomOnRequestErrorMock).not.toHaveBeenCalled();
  });

  it("still reports to Sentry when the Axiom handler throws", async () => {
    axiomOnRequestErrorMock.mockImplementation(() => {
      throw new Error("axiom down");
    });
    await callOnRequestError(nextError("render failed"));

    expect(captureRequestErrorMock).toHaveBeenCalledTimes(1);
  });
});
