import type { TransactionSql } from "postgres";
import { describe, expect, it } from "vitest";

import { acquireBackfillLocks, type BackfillLockRetry, parseLockAttempts } from "./backfill-locks";

/** A transaction whose NOWAIT lock on `profiles` fails `failures` times, then succeeds. */
function fakeTransaction(failures: number) {
  let remaining = failures;
  const sp = (first: unknown, ...values: unknown[]) => {
    if (!Array.isArray(first)) return first;
    const blocked = values.includes("public.profiles");
    if (blocked && remaining > 0) {
      remaining -= 1;
      return Promise.reject(Object.assign(new Error("could not obtain lock"), { code: "55P03" }));
    }
    return Promise.resolve([]);
  };
  const tx = { savepoint: (fn: (savepoint: typeof sp) => Promise<unknown>) => fn(sp) };
  return tx as unknown as TransactionSql;
}

describe("acquireBackfillLocks", () => {
  it("jitters each backoff within one backoff step", async () => {
    const retries: BackfillLockRetry[] = [];
    const draws = [0, 0.5, 0.999];
    const result = await acquireBackfillLocks(fakeTransaction(3), {
      backoffMs: 100,
      log: (retry) => retries.push(retry),
      sleep: async () => undefined,
      random: () => draws.shift() ?? 0,
    });
    expect(result).toEqual({ attempts: 4 });
    expect(retries.map((retry) => retry.waitMs)).toEqual([100, 250, 399]);
    expect(retries.every((retry) => retry.table === "profiles")).toBe(true);
  });

  it("stops after maxAttempts and says to rerun", async () => {
    await expect(
      acquireBackfillLocks(fakeTransaction(5), { maxAttempts: 3, log: () => undefined, sleep: async () => undefined }),
    ).rejects.toThrow(/after 3 attempts \(last blocked on profiles\); rerun when member traffic is low/);
  });

  it("rejects a maxAttempts that is not a positive integer", async () => {
    await expect(acquireBackfillLocks(fakeTransaction(0), { maxAttempts: 0 })).rejects.toThrow(/positive integer/);
  });
});

describe("parseLockAttempts", () => {
  it("keeps the default when unset or empty", () => {
    expect(parseLockAttempts(undefined)).toBeUndefined();
    expect(parseLockAttempts("")).toBeUndefined();
  });

  it("reads a positive integer", () => {
    expect(parseLockAttempts("20")).toBe(20);
  });

  it.each(["0", "-1", "2.5", "many"])("rejects %s", (value) => {
    expect(() => parseLockAttempts(value)).toThrow(/positive integer/);
  });
});
