import type { TransactionSql } from "postgres";
import { describe, expect, it } from "vitest";

import {
  acquireBackfillLocks,
  BACKFILL_ROW_LOCK_TIMEOUT,
  type BackfillLockRetry,
  parseLockAttempts,
  withBackfillLocks,
} from "./backfill-locks";

/**
 * A transaction whose NOWAIT lock on `profiles` fails `failures` times, then succeeds. It records each
 * statement's text and values in `statements`, and answers the lock_timeout read with "5s".
 */
function fakeTransaction(failures: number, statements: string[] = []) {
  let remaining = failures;
  const sp = (first: unknown, ...values: unknown[]) => {
    if (!Array.isArray(first)) return first;
    statements.push(`${first.join("?")} ${JSON.stringify(values)}`);
    const blocked = values.includes("public.profiles");
    if (blocked && remaining > 0) {
      remaining -= 1;
      return Promise.reject(Object.assign(new Error("could not obtain lock"), { code: "55P03" }));
    }
    if (first.join("?").includes("current_setting('lock_timeout')")) return Promise.resolve([{ value: "5s" }]);
    return Promise.resolve([]);
  };
  const tx = { savepoint: (fn: (savepoint: typeof sp) => Promise<unknown>) => fn(sp) };
  return tx as unknown as TransactionSql;
}

const quiet = { log: () => undefined, sleep: async () => undefined };

/** A Postgres error as postgres.js surfaces it. */
function pgError(code: string, where?: string) {
  return Object.assign(new Error(code === "40P01" ? "deadlock detected" : "canceling statement due to lock timeout"), {
    code,
    where,
  });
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
    expect(retries.every((retry) => retry.table === "profiles" && retry.sqlstate === "55P03")).toBe(true);
  });

  it("stops after maxAttempts and says to rerun", async () => {
    await expect(
      acquireBackfillLocks(fakeTransaction(5), { maxAttempts: 3, log: () => undefined, sleep: async () => undefined }),
    ).rejects.toThrow(
      /after 3 attempts \(last blocked on profiles, SQLSTATE 55P03\); nothing was committed; rerun when member traffic is low/,
    );
  });

  it("rejects a maxAttempts that is not a positive integer", async () => {
    await expect(acquireBackfillLocks(fakeTransaction(0), { maxAttempts: 0 })).rejects.toThrow(/positive integer/);
  });
});

describe("withBackfillLocks", () => {
  it("runs the body under the row lock timeout and then restores the previous one", async () => {
    const statements: string[] = [];
    const order: string[] = [];
    const { result } = await withBackfillLocks(
      fakeTransaction(0, statements),
      async () => {
        order.push(`body after ${statements.length} statements`);
        return "done";
      },
      quiet,
    );
    expect(result).toBe("done");
    const set = statements.findIndex((text) => text.includes(`"${BACKFILL_ROW_LOCK_TIMEOUT}"`));
    const lastLock = statements.findLastIndex((text) => text.includes("NOWAIT"));
    expect(set, "timeout set after the NOWAIT acquisition").toBeGreaterThan(lastLock);
    expect(order).toEqual([`body after ${set + 1} statements`]);
    expect(statements.at(-1), "previous timeout restored").toContain('"5s"');
  });

  it.each([
    ["55P03", 'while locking tuple (0,3) in relation "profiles"', "profiles"],
    ["40P01", 'while inserting index tuple (0,7) in relation "events_pkey"', "events_pkey"],
    ["55P03", undefined, "a row lock"],
  ])("retries the whole attempt on %s and logs the blocked relation", async (code, where, table) => {
    const retries: BackfillLockRetry[] = [];
    let runs = 0;
    const { result, attempts } = await withBackfillLocks(
      fakeTransaction(0),
      async () => {
        runs += 1;
        if (runs === 1) throw pgError(code, where);
        return runs;
      },
      { ...quiet, log: (retry) => retries.push(retry) },
    );
    expect({ result, attempts }).toEqual({ result: 2, attempts: 2 });
    expect(retries).toEqual([expect.objectContaining({ attempt: 1, maxAttempts: 8, sqlstate: code, table })]);
  });

  it("gives up after maxAttempts naming the relation and SQLSTATE", async () => {
    const body = async () => {
      throw pgError("40P01", 'while locking tuple (1,2) in relation "event_migration_mappings"');
    };
    await expect(withBackfillLocks(fakeTransaction(0), body, { ...quiet, maxAttempts: 2 })).rejects.toThrow(
      /after 2 attempts \(last blocked on event_migration_mappings, SQLSTATE 40P01\); nothing was committed/,
    );
  });

  it("does not retry other errors", async () => {
    let runs = 0;
    const body = async () => {
      runs += 1;
      throw Object.assign(new Error("duplicate key"), { code: "23505" });
    };
    await expect(withBackfillLocks(fakeTransaction(0), body, quiet)).rejects.toThrow("duplicate key");
    expect(runs).toBe(1);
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
