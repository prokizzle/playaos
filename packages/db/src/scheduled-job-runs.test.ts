import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

// `tx.execute(sql`...`)` on drizzle-orm/postgres-js resolves to a plain array of rows,
// not `{ rows: [...] }` — keep the mock shape to match.
const { mockExecute, mockTxExecute, mockTransaction } = vi.hoisted(() => {
  const txExecute = vi.fn();
  return {
    mockExecute: vi.fn(),
    mockTxExecute: txExecute,
    mockTransaction: vi.fn(async (fn: (tx: { execute: typeof txExecute }) => Promise<unknown>) =>
      fn({ execute: txExecute }),
    ),
  };
});

vi.mock("./client", () => ({ dbAdmin: { execute: mockExecute, transaction: mockTransaction } }));

import { acquireJobLease, finishJobRun } from "./scheduled-job-runs";

const dialect = new PgDialect();
function rendered(query: unknown): { sql: string; params: unknown[] } {
  const { sql, params } = dialect.sqlToQuery(query as SQL);
  return { sql: sql.replace(/\s+/g, " ").trim(), params };
}

const JOB = "email-retry";
const INVOCATION = "6f1d2c1e-1d2a-4c3b-9e8f-7a6b5c4d3e2f";
const RUN_ID = "0b6f7c8d-9e0a-4b1c-8d2e-3f4a5b6c7d8e";

beforeEach(() => {
  mockExecute.mockReset();
  mockTxExecute.mockReset();
  mockTransaction.mockClear();
});

describe("acquireJobLease", () => {
  it("reaps expired leases, then inserts the running row, in one transaction", async () => {
    mockTxExecute.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: RUN_ID }]);

    await expect(acquireJobLease(JOB, INVOCATION, 180_000)).resolves.toBe(RUN_ID);

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockExecute).not.toHaveBeenCalled();
    expect(mockTxExecute).toHaveBeenCalledTimes(2);

    const [reap, insert] = mockTxExecute.mock.calls.map(([query]) => rendered(query));
    expect(reap.sql).toBe(
      "UPDATE scheduled_job_runs SET status = 'failed', error = 'lease_expired', finished_at = now() " +
        "WHERE job = $1 AND status = 'running' AND lease_expires_at < now()",
    );
    expect(reap.params).toEqual([JOB]);

    expect(insert.sql).toBe(
      "INSERT INTO scheduled_job_runs (job, invocation_id, lease_expires_at) " +
        "VALUES ($1, $2::uuid, now() + $3::integer * interval '1 millisecond') ON CONFLICT DO NOTHING RETURNING id",
    );
    expect(insert.params).toEqual([JOB, INVOCATION, 180_000]);
  });

  it("returns null when another run holds the lease (the insert conflicts and returns no row)", async () => {
    mockTxExecute.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    await expect(acquireJobLease(JOB, INVOCATION, 180_000)).resolves.toBeNull();
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects leaseMs %s without touching the database", async (leaseMs) => {
    await expect(acquireJobLease(JOB, INVOCATION, leaseMs)).rejects.toThrow(RangeError);

    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("propagates a database failure instead of reporting the lease as held", async () => {
    mockTxExecute.mockRejectedValueOnce(new Error("connection reset"));

    await expect(acquireJobLease(JOB, INVOCATION, 180_000)).rejects.toThrow("connection reset");
  });
});

describe("finishJobRun", () => {
  it("records status, stats, error and finish time on a running row", async () => {
    mockExecute.mockResolvedValueOnce([{ id: RUN_ID }]);

    await finishJobRun(RUN_ID, "failed", { sent: 2, deferred: 1 }, "SMTP timeout");

    expect(mockExecute).toHaveBeenCalledTimes(1);
    const update = rendered(mockExecute.mock.calls[0][0]);
    expect(update.sql).toBe(
      "UPDATE scheduled_job_runs SET status = $1, stats = $2::jsonb, error = $3, finished_at = now() " +
        "WHERE id = $4::uuid AND status = 'running' RETURNING id",
    );
    expect(update.params).toEqual(["failed", '{"sent":2,"deferred":1}', "SMTP timeout", RUN_ID]);
  });

  it("writes a null error when none is given", async () => {
    mockExecute.mockResolvedValueOnce([{ id: RUN_ID }]);

    await finishJobRun(RUN_ID, "success", {});

    expect(rendered(mockExecute.mock.calls[0][0]).params).toEqual(["success", "{}", null, RUN_ID]);
  });

  it("throws when the run is no longer running, so a lease shorter than the run is loud", async () => {
    mockExecute.mockResolvedValueOnce([]);

    await expect(finishJobRun(RUN_ID, "partial", { sent: 50 })).rejects.toThrow(/is not running/);
  });
});
