// @vitest-environment node

import { describe, expect, it } from "vitest";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const fixture = new URL("./postgres-stall.fixture.ts", import.meta.url);

interface Result {
  outcomes: string[];
  recovery: string[];
  unhandled: string[];
  received: string[];
  simple: string[];
  callbackRuns: number;
  openConnections: number;
}

describe.concurrent.each(["esm", "cjs"])("postgres stalled connection (%s)", (format) => {
  /** Runs a scenario. Whatever happened in it, the pool must be usable again afterwards. */
  async function reproduce(mode: string): Promise<Result> {
    const { stdout } = await run(process.execPath, [fixture.pathname, format, mode], { timeout: 40_000 });
    const result = JSON.parse(stdout) as Result;
    expect(result.recovery).toEqual(["ok", "ok", "ok"]);
    expect(result.openConnections).toBeLessThanOrEqual(3);
    expect(result.unhandled).toEqual([]);
    return result;
  }

  it.each(["parse", "bind"])(
    "frees all three pool slots when the server never answers %s",
    async (mode) => {
      const result = await reproduce(mode);
      expect(result.outcomes).toEqual(["CONNECTION_STALLED", "CONNECTION_STALLED", "CONNECTION_STALLED", "ok"]);
    },
    45_000,
  );

  it("frees the slots of stalled queries without parameters", async () => {
    const result = await reproduce("no-parameters");
    expect(result.outcomes).toEqual(["CONNECTION_STALLED", "CONNECTION_STALLED", "CONNECTION_STALLED", "ok"]);
  }, 45_000);

  it("keeps several statements in one string on the simple protocol, the only one that accepts them", async () => {
    const result = await reproduce("several-statements");
    expect(result.outcomes).toEqual(["ok"]);
    expect(result.simple).toEqual(["select one; select two"]);
  }, 45_000);

  it("reports a stalled write without sending it again", async () => {
    const result = await reproduce("write");
    expect(result.outcomes).toEqual(["CONNECTION_STALLED"]);
    expect(result.received.filter((statement) => statement.startsWith("insert"))).toHaveLength(1);
  }, 45_000);

  it("lets a query run for longer than the limit", async () => {
    expect((await reproduce("slow")).outcomes).toEqual(["ok", "ok", "ok"]);
  }, 45_000);

  it("does not count the time a query waits behind a long one", async () => {
    expect((await reproduce("pipelined")).outcomes).toEqual(["ok", "ok", "ok", "ok"]);
  }, 45_000);

  it("fails the whole transaction when one statement stalls, without repeating or committing it", async () => {
    const result = await reproduce("transaction");
    expect(result.outcomes).toEqual(["CONNECTION_STALLED"]);
    expect(result.callbackRuns).toBe(1);
    expect(result.received.filter((statement) => statement.includes("stall_bind"))).toHaveLength(1);
    expect(result.received).not.toContain("commit");
  }, 45_000);

  it("leaves a transaction alone while it runs a long query or sits idle", async () => {
    const result = await reproduce("slow-transaction");
    expect(result.outcomes).toEqual(["committed"]);
    expect(result.callbackRuns).toBe(1);
    expect(result.received).toContain("commit");
  }, 45_000);

  it("accepts an answer that arrived while the process was suspended", async () => {
    expect((await reproduce("freeze")).outcomes).toEqual(["undefined"]);
  }, 45_000);

  it("reports a refused login on the slot that stalled", async () => {
    expect((await reproduce("refused")).outcomes).toEqual(["CONNECTION_STALLED", "53300", "false"]);
  }, 45_000);

  it("gives the retry a new connection when the whole pool is dead", async () => {
    expect((await reproduce("dead-pool")).outcomes).toEqual(["CONNECTION_STALLED", "ok"]);
  }, 45_000);

  it("gives the retry a new connection when the others are busy", async () => {
    expect((await reproduce("busy-pool")).outcomes).toEqual(["ok", "ok", "CONNECTION_STALLED", "fresh"]);
  }, 45_000);

  it("sends nothing more for a transaction that lost its connection", async () => {
    const result = await reproduce("transaction-cleanup");
    expect(result.outcomes).toEqual(["CONNECTION_STALLED", "callback finished"]);
    expect(result.received).not.toContain("rollback");
  }, 45_000);

  it("keeps a lost transaction out of the transaction that reuses its connection", async () => {
    const result = await reproduce("transaction-reused");
    expect(result.outcomes).toEqual(["CONNECTION_STALLED", "committed", "committed", "committed"]);
    expect(result.received).not.toContain("insert late, $1");
    expect(result.received).not.toContain("rollback");
    expect(result.received.filter((statement) => statement === "commit")).toHaveLength(3);
  }, 45_000);

  it("rejects what a transaction still sends after its rollback or commit", async () => {
    const result = await reproduce("late-statement");
    expect(result.outcomes).toEqual([
      "22012",
      "TRANSACTION_ENDED",
      "TRANSACTION_ENDED",
      "committed",
      "TRANSACTION_ENDED",
    ]);
    expect(result.received.filter((statement) => statement.includes("late"))).toEqual([]);
  }, 45_000);

  it("rejects what is sent on a reserved connection after its release", async () => {
    const result = await reproduce("late-reserve");
    expect(result.outcomes).toEqual(["CONNECTION_RELEASED"]);
    expect(result.received).not.toContain("insert late, $1");
  }, 45_000);

  it("gives a cancelled query its own answer, and not the next one", async () => {
    expect((await reproduce("cancel")).outcomes).toEqual(["ok", "ok", "ok"]);
  }, 45_000);

  it("does not put a reserved connection that stalled back in the pool", async () => {
    expect((await reproduce("reserve")).outcomes).toEqual(["CONNECTION_STALLED", "ok"]);
  }, 45_000);

  it("lets end() finish after a stall", async () => {
    expect((await reproduce("end")).outcomes).toEqual(["ended", "CONNECTION_STALLED", "ended"]);
  }, 45_000);

  it("rejects what a reset transaction still sends, and keeps it out of the next one", async () => {
    const result = await reproduce("reset-transaction");
    expect(result.outcomes).toEqual(["CONNECTION_CLOSED", "CONNECTION_CLOSED", "ok"]);
    expect(result.received).not.toContain("select late");
  }, 45_000);

  it("settles a query that is handed a connection being reset", async () => {
    const [held, ...retries] = (await reproduce("reset-pool")).outcomes;
    expect(held).toBe("ECONNRESET");
    // Which of the two depends on how the close is timed.
    for (const retry of retries) expect(["ok", "rejected"]).toContain(retry);
  }, 45_000);

  it("gets its slots back when a dead server never confirms an idle close", async () => {
    expect((await reproduce("dead-goodbye")).outcomes).toEqual(["ok"]);
  }, 45_000);

  it("rejects the statements that wait inside a lost transaction", async () => {
    expect((await reproduce("queued-transaction")).outcomes).toEqual(new Array(4).fill("CONNECTION_STALLED"));
  }, 45_000);

  it("rejects the statements that wait on a lost reserved connection", async () => {
    expect((await reproduce("queued-reserve")).outcomes).toEqual(new Array(3).fill("CONNECTION_STALLED"));
  }, 45_000);

  it("does not report a stall when the process was suspended before the query was sent", async () => {
    expect((await reproduce("freeze-before-write")).outcomes).toEqual(["ok"]);
  }, 45_000);

  it("returns the first row in place after a query that failed part way", async () => {
    expect((await reproduce("partial-result")).outcomes).toEqual(["22012", "ok"]);
  }, 45_000);

  it("rejects only the query that has an undefined parameter", async () => {
    const outcomes = ["ok", "UNDEFINED_VALUE", "ok", "UNDEFINED_VALUE", "ok"];
    expect((await reproduce("bad-parameter")).outcomes).toEqual(outcomes);
  }, 45_000);

  it("gives up when the server keeps closing the connection during login", async () => {
    expect((await reproduce("closed-login")).outcomes).toEqual(["CONNECTION_CLOSED", "a few attempts", "ok"]);
  }, 45_000);

  it.each(["begin", "catalog"])(
    "recovers when the server never answers the %s statement",
    async (mode) => {
      expect((await reproduce(mode)).outcomes).toEqual(["CONNECTION_STALLED"]);
    },
    45_000,
  );
});
