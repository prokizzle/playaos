import { describe, expect, it, vi } from "vitest";

const initMock = vi.fn();

vi.mock("@sentry/nextjs", () => ({
  init: initMock,
  replayIntegration: vi.fn(() => ({})),
  feedbackIntegration: vi.fn(() => ({ name: "Feedback" })),
  captureRouterTransitionStart: vi.fn(),
}));

describe("portal instrumentation-client", () => {
  it("wires the shared client beforeSend filter", async () => {
    const { filterClientSentryEvent } = await import("./lib/sentry-client-before-send");
    await import("./instrumentation-client");
    expect(initMock).toHaveBeenCalledTimes(1);
    const config = initMock.mock.calls[0]?.[0] as { beforeSend?: unknown };
    expect(config.beforeSend).toBe(filterClientSentryEvent);
  });

  it("registers the User Feedback widget", async () => {
    await import("./instrumentation-client");
    const config = initMock.mock.calls[0]?.[0] as { integrations?: { name?: string }[] };
    expect(config.integrations?.map((i) => i.name)).toContain("Feedback");
  });
});
