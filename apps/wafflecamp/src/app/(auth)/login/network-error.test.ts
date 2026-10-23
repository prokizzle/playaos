import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

import { logError } from "@/lib/errors/logger";

import { isTransientNetworkError, reportTransientNetworkError, TRANSIENT_NETWORK_ERROR_MESSAGE } from "./network-error";

describe("login network errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    "Failed to fetch",
    "Load failed",
    "network error",
    "NetworkError",
    "Network request failed",
  ])("matches transient TypeError message %s", (message) => {
    expect(isTransientNetworkError(new TypeError(message))).toBe(true);
  });

  it("does not match non-TypeError values", () => {
    expect(isTransientNetworkError(new Error("Failed to fetch"))).toBe(false);
    expect(isTransientNetworkError("Failed to fetch")).toBe(false);
  });

  it("logs transient network errors to Axiom without Sentry", () => {
    const err = new TypeError("Load failed");

    expect(reportTransientNetworkError(err, "magicLink")).toBe(true);

    expect(logError).toHaveBeenCalledWith(err, { action: "magicLink" }, { captureSentry: false });
  });

  it("ignores non-transient errors", () => {
    expect(reportTransientNetworkError(new TypeError("Invalid URL"), "magicLink")).toBe(false);

    expect(logError).not.toHaveBeenCalled();
  });

  it("uses the friendly login error copy", () => {
    expect(TRANSIENT_NETWORK_ERROR_MESSAGE).toMatch(/check your connection/i);
  });
});
