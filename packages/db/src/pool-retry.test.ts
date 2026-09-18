import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isPoolCheckoutTimeout, withPoolRetry } from "./pool-retry";

function poolCheckoutTimeout(message = "(ECHECKOUTTIMEOUT) unable to check out connection from the pool"): Error {
  return Object.assign(new Error(message), { code: "ECHECKOUTTIMEOUT" });
}

describe("isPoolCheckoutTimeout", () => {
  it("matches an Error whose code is ECHECKOUTTIMEOUT", () => {
    expect(isPoolCheckoutTimeout(poolCheckoutTimeout())).toBe(true);
  });

  it("matches an Error whose message contains ECHECKOUTTIMEOUT even without code", () => {
    expect(isPoolCheckoutTimeout(new Error("driver said ECHECKOUTTIMEOUT while waiting"))).toBe(true);
  });

  it("ignores unrelated errors", () => {
    expect(isPoolCheckoutTimeout(new Error('relation "profiles" does not exist'))).toBe(false);
  });

  it.each([null, undefined, "ECHECKOUTTIMEOUT", 42])("treats non-Error %o as non-retryable", (value) => {
    expect(isPoolCheckoutTimeout(value)).toBe(false);
  });
});

describe("withPoolRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the first successful result without retrying", async () => {
    const run = vi.fn<() => Promise<string>>().mockResolvedValue("ok");

    await expect(withPoolRetry(run)).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("retries on pool-checkout timeout and resolves when the next attempt succeeds", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValueOnce(poolCheckoutTimeout()).mockResolvedValueOnce("ok");

    const resultPromise = withPoolRetry(run);
    await vi.runAllTimersAsync();

    await expect(resultPromise).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("does not retry unrelated failures", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('relation "profiles" does not exist'));

    await expect(withPoolRetry(run)).rejects.toThrow('relation "profiles" does not exist');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("throws once default retries are exhausted", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(poolCheckoutTimeout());

    const resultPromise = withPoolRetry(run);
    const assertion = expect(resultPromise).rejects.toMatchObject({ code: "ECHECKOUTTIMEOUT" });
    await vi.runAllTimersAsync();
    await assertion;

    // Initial attempt plus DEFAULT_RETRIES (2) retries → three calls total.
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("waits with linear backoff between retries", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(poolCheckoutTimeout())
      .mockRejectedValueOnce(poolCheckoutTimeout())
      .mockResolvedValueOnce("ok");

    const resultPromise = withPoolRetry(run, { baseDelayMs: 100 });
    await vi.advanceTimersByTimeAsync(99);
    expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(200);
    await expect(resultPromise).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("rethrows a non-checkout failure raised on a retry attempt", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(poolCheckoutTimeout())
      .mockRejectedValueOnce(new Error('relation "profiles" does not exist'));

    const assertion = expect(withPoolRetry(run, { retries: 1, baseDelayMs: 0 })).rejects.toThrow(
      'relation "profiles" does not exist',
    );
    await vi.runAllTimersAsync();
    await assertion;
    expect(run).toHaveBeenCalledTimes(2);
  });
});
