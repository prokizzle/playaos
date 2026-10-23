import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("resend", () => ({
  Resend: class MockResend {
    emails = { send: vi.fn() };
  },
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

describe("resend-client", () => {
  const originalEnv = process.env.RESEND_API_KEY;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env.RESEND_API_KEY = "re_test_123";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.RESEND_API_KEY = originalEnv;
  });

  it("getResend returns a singleton instance", async () => {
    const { getResend } = await import("./resend-client");

    const a = getResend();
    const b = getResend();
    expect(a).toBe(b);
  });

  it("getResend throws when RESEND_API_KEY is not set", async () => {
    delete process.env.RESEND_API_KEY;
    const { getResend } = await import("./resend-client");

    expect(() => getResend()).toThrow("RESEND_API_KEY environment variable is not set");
  });

  it("enqueueResend executes the function and returns its result", async () => {
    const { enqueueResend } = await import("./resend-client");

    const result = await enqueueResend(() => Promise.resolve("ok"));
    expect(result).toBe("ok");
  });

  it("enqueueResend propagates errors to the caller", async () => {
    const { enqueueResend } = await import("./resend-client");

    await expect(enqueueResend(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  });

  it("enqueueResend throws when queue returns undefined (task aborted/timed-out, line 38)", async () => {
    const { enqueueResend, resendQueue } = await import("./resend-client");

    vi.spyOn(resendQueue, "add").mockResolvedValueOnce(undefined as never);

    await expect(enqueueResend(() => Promise.resolve("value"))).rejects.toThrow(
      "Resend queue task was aborted or timed out",
    );
  });

  it("enqueueResendFireAndForget logs errors instead of throwing", async () => {
    const { logError } = await import("@/lib/errors/logger");
    const { enqueueResendFireAndForget, resendQueue } = await import("./resend-client");

    enqueueResendFireAndForget(() => Promise.reject(new Error("silent")));

    // Wait for the queue to drain
    await resendQueue.onIdle();

    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "silent" }),
      expect.objectContaining({ action: "enqueueResendFireAndForget" }),
    );
  });

  it("serializes concurrent calls through the queue", async () => {
    const { enqueueResend } = await import("./resend-client");

    const order: number[] = [];

    const p1 = enqueueResend(async () => {
      order.push(1);
      return 1;
    });
    const p2 = enqueueResend(async () => {
      order.push(2);
      return 2;
    });

    await Promise.all([p1, p2]);
    expect(order).toEqual([1, 2]);
  });
});
