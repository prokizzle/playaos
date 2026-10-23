import { describe, expect, it, vi } from "vitest";

import { isTransientSupabaseError, retryOnTransientError } from "./transient";

describe("isTransientSupabaseError", () => {
  it.each([
    "TypeError: fetch failed",
    "Client network socket disconnected before secure TLS connection was established (ECONNRESET)",
    "connect ETIMEDOUT 10.0.0.1:443",
    "socket hang up",
    "network request failed",
  ])("treats %s as transient", (message) => {
    expect(isTransientSupabaseError({ message })).toBe(true);
  });

  it.each([
    'duplicate key value violates unique constraint "email_logs_pkey"',
    "permission denied for table email_logs",
  ])("treats %s as permanent", (message) => {
    expect(isTransientSupabaseError({ message })).toBe(false);
  });

  it("treats a missing error as permanent", () => {
    expect(isTransientSupabaseError(null)).toBe(false);
  });
});

describe("retryOnTransientError", () => {
  it("returns the first successful result without retrying", async () => {
    const run = vi.fn().mockResolvedValue({ data: { id: "row-1" }, error: null });

    const result = await retryOnTransientError(run, [0, 0]);

    expect(result).toEqual({ data: { id: "row-1" }, error: null });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("retries a transient failure and returns the eventual success", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { message: "TypeError: fetch failed" } })
      .mockResolvedValueOnce({ data: { id: "row-1" }, error: null });

    const result = await retryOnTransientError(run, [0, 0]);

    expect(result.error).toBeNull();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("gives up after the configured delays are exhausted", async () => {
    const run = vi.fn().mockResolvedValue({ data: null, error: { message: "ECONNRESET" } });

    const result = await retryOnTransientError(run, [0, 0]);

    expect(result.error).toEqual({ message: "ECONNRESET" });
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("does not retry a permanent failure", async () => {
    const run = vi.fn().mockResolvedValue({ data: null, error: { message: "permission denied" } });

    await retryOnTransientError(run, [0, 0]);

    expect(run).toHaveBeenCalledTimes(1);
  });
});
