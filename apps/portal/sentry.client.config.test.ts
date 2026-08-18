import { describe, expect, it, vi } from "vitest";

const initMock = vi.fn();

vi.mock("@sentry/nextjs", () => ({
  init: initMock,
  replayIntegration: vi.fn(() => ({})),
}));

describe("portal sentry.client.config", () => {
  it("wires the shared client beforeSend filter", async () => {
    const { filterClientSentryEvent } = await import("./src/lib/sentry-client-before-send");
    await import("./sentry.client.config");
    expect(initMock).toHaveBeenCalledTimes(1);
    const config = initMock.mock.calls[0]?.[0] as { beforeSend?: unknown };
    expect(config.beforeSend).toBe(filterClientSentryEvent);
  });
});
