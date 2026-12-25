import { describe, expect, it } from "vitest";

import {
  createApiKeyAuthThrottle,
  DEFAULT_AUTH_FAILURE_WINDOW_MS,
  DEFAULT_MAX_AUTH_FAILURES,
  DEFAULT_MAX_KEY_FAILURES,
  type FailureOutcome,
} from "./api-key-auth-throttle";

const T0 = 1_000_000;
const IP = "203.0.113.7";

type Throttle = ReturnType<typeof createApiKeyAuthThrottle>;

/** Record `times` failures; `wellFormed` marks them as well-formed unknown keys. */
function fail(throttle: Throttle, ip: string, times: number, now = T0, wellFormed = false): FailureOutcome {
  let last: FailureOutcome = { failures: 0, keyFailures: 0, tripped: null };
  for (let i = 0; i < times; i++) last = throttle.recordFailure(ip, now, wellFormed);
  return last;
}

describe("createApiKeyAuthThrottle", () => {
  it("defaults to 20 failures, or 200 well-formed-key failures, per 5 minutes", () => {
    expect(DEFAULT_MAX_AUTH_FAILURES).toBe(20);
    expect(DEFAULT_MAX_KEY_FAILURES).toBe(200);
    expect(DEFAULT_AUTH_FAILURE_WINDOW_MS).toBe(300_000);
  });

  it("refuses requests without a well-formed key once the IP reaches the failure limit", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 3, windowMs: 60_000 });
    fail(throttle, IP, 2);
    expect(throttle.check(IP, null, T0)).toBeNull();
    expect(fail(throttle, IP, 1)).toEqual({ failures: 3, keyFailures: 0, tripped: "credentials" });
    expect(throttle.check(IP, null, T0 + 10_000)).toEqual({ retryAfter: 50, rejected: 1 });
    expect(throttle.check(IP, null, T0 + 10_000)).toEqual({ retryAfter: 50, rejected: 2 });
  });

  it("still validates a well-formed key from that IP until the well-formed-key limit", () => {
    // Shared egress: another tenant's 401s must not lock out a camp's valid key that this
    // instance has not seen yet (a new instance during scale-out).
    const throttle = createApiKeyAuthThrottle({ maxFailures: 3, maxKeyFailures: 5 });
    fail(throttle, IP, 10);
    expect(throttle.check(IP, null, T0)).not.toBeNull();
    expect(throttle.check(IP, "unseen-camp-key", T0)).toBeNull();
  });

  it("refuses unknown well-formed keys once well-formed failures reach their own limit", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 3, maxKeyFailures: 5 });
    fail(throttle, IP, 4, T0, true);
    expect(throttle.check(IP, "guess", T0)).toBeNull();
    expect(fail(throttle, IP, 1, T0, true)).toEqual({ failures: 5, keyFailures: 5, tripped: "keys" });
    expect(throttle.check(IP, "guess", T0)).not.toBeNull();
  });

  it("reports each threshold once per window", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 2, maxKeyFailures: 3 });
    expect(throttle.recordFailure(IP, T0, true).tripped).toBeNull();
    expect(throttle.recordFailure(IP, T0, true).tripped).toBe("credentials");
    expect(throttle.recordFailure(IP, T0, true).tripped).toBe("keys");
    expect(throttle.recordFailure(IP, T0, true).tripped).toBeNull();
    expect(throttle.recordFailure(IP, T0, false).tripped).toBeNull();
  });

  it("never counts one IP's failures against another IP", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 2, maxKeyFailures: 2 });
    fail(throttle, IP, 5, T0, true);
    expect(throttle.check("198.51.100.1", null, T0)).toBeNull();
    expect(throttle.check("198.51.100.1", "some-key-hash", T0)).toBeNull();
  });

  it("forgets the IP once the window ends", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 2, windowMs: 60_000 });
    fail(throttle, IP, 2);
    expect(throttle.check(IP, null, T0 + 59_999)).not.toBeNull();
    expect(throttle.check(IP, null, T0 + 60_000)).toBeNull();
    expect(throttle.recordFailure(IP, T0 + 60_000, false)).toEqual({ failures: 1, keyFailures: 0, tripped: null });
  });

  it("rounds retryAfter up and never below 1", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 1, windowMs: 60_000 });
    fail(throttle, IP, 1);
    expect(throttle.check(IP, null, T0 + 59_999)?.retryAfter).toBe(1);
    expect(throttle.check(IP, null, T0 + 10_500)?.retryAfter).toBe(50);
  });

  it("lets a key this instance already validated through an IP refusing well-formed keys", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 1, maxKeyFailures: 1 });
    throttle.rememberValidKey("good-hash", T0);
    fail(throttle, IP, 1, T0, true);
    expect(throttle.check(IP, "good-hash", T0)).toBeNull();
    expect(throttle.check(IP, "other-hash", T0)).not.toBeNull();
    expect(throttle.check(IP, null, T0)).not.toBeNull();
  });

  it("expires known-good keys after their TTL", () => {
    const throttle = createApiKeyAuthThrottle({
      maxFailures: 1,
      maxKeyFailures: 1,
      knownKeyTtlMs: 1_000,
      windowMs: 60_000,
    });
    throttle.rememberValidKey("good-hash", T0);
    fail(throttle, IP, 1, T0, true);
    expect(throttle.check(IP, "good-hash", T0 + 999)).toBeNull();
    expect(throttle.check(IP, "good-hash", T0 + 1_000)).not.toBeNull();
  });

  it("keeps the IP map bounded, evicting expired entries first, then the oldest", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 1, windowMs: 60_000, maxTrackedIps: 2 });
    fail(throttle, "ip-a", 1, T0);
    fail(throttle, "ip-b", 1, T0 + 1);
    // ip-c pushes the map past its bound: ip-a, the oldest, is evicted.
    fail(throttle, "ip-c", 1, T0 + 2);
    expect(throttle.check("ip-a", null, T0 + 3)).toBeNull();
    expect(throttle.check("ip-b", null, T0 + 3)).not.toBeNull();
    expect(throttle.check("ip-c", null, T0 + 3)).not.toBeNull();
    // After ip-b's window ends it is pruned as expired, so ip-c survives the next insert.
    fail(throttle, "ip-d", 1, T0 + 60_001);
    expect(throttle.check("ip-c", null, T0 + 60_001)).not.toBeNull();
    expect(throttle.check("ip-d", null, T0 + 60_001)).not.toBeNull();
  });

  it("keeps the known-key map bounded", () => {
    const throttle = createApiKeyAuthThrottle({ maxFailures: 1, maxKeyFailures: 1, maxKnownKeys: 2 });
    throttle.rememberValidKey("k1", T0);
    throttle.rememberValidKey("k2", T0);
    throttle.rememberValidKey("k3", T0);
    fail(throttle, IP, 1, T0, true);
    expect(throttle.check(IP, "k1", T0)).not.toBeNull();
    expect(throttle.check(IP, "k2", T0)).toBeNull();
    expect(throttle.check(IP, "k3", T0)).toBeNull();
  });
});
