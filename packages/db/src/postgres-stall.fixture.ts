import postgresEsm from "postgres";

import { createRequire } from "node:module";
import net from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

const postgres: typeof postgresEsm =
  process.argv[2] === "cjs" ? createRequire(import.meta.url)("postgres") : postgresEsm;
const mode = process.argv[3];

const STALL_TIMEOUT_SECONDS = 1;
const LONGER_THAN_STALL_MS = 2500;
const FREEZE_MS = 1500;
const CANCEL_REQUEST = 80877102;
/** A query still waiting after this long is reported as hanging. */
const HANG_MS = 12_000;

const sockets = new Set<net.Socket>();
const unhandled: string[] = [];
const received: string[] = [];
/** The statements of `received` that used the simple protocol. */
const simple: string[] = [];
const silent = new Set<net.Socket>();
let stalledOnce = false;
let refuseLogins = false;
let closeLogins = false;
let logins = 0;

function code(error: unknown): string {
  return error instanceof Error && "code" in error ? String(error.code) : String(error);
}

process.on("unhandledRejection", (error) => unhandled.push(code(error)));

function int32(value: number) {
  const buffer = Buffer.alloc(4);
  buffer.writeInt32BE(value);
  return buffer;
}

function int16(value: number) {
  const buffer = Buffer.alloc(2);
  buffer.writeInt16BE(value);
  return buffer;
}

function frame(type: string, body: Buffer = Buffer.alloc(0)) {
  return Buffer.concat([Buffer.from(type), int32(body.length + 4), body]);
}

// One text column named "value", and one row holding "ok".
const columns = frame(
  "T",
  Buffer.concat([int16(1), Buffer.from("value\0"), int32(0), int16(0), int32(25), int16(-1), int32(-1), int16(0)]),
);
const row = frame("D", Buffer.concat([int16(1), int32(2), Buffer.from("ok")]));

// A local PostgreSQL wire peer. No real database, credentials, or Docker are used.
// A marker in the SQL text picks the behaviour of a statement:
//   stall_parse  never answers Parse/Describe
//   stall_bind   answers Parse/Describe, never answers Bind/Execute
//   slow         acknowledges Bind, then executes for longer than the limit
//   hold         acknowledges Bind, then never answers
//   reset        closes the connection with a TCP reset
//   partial      sends two rows, then fails
//   freeze       answers, then blocks this process for longer than the limit before it can read the answer
// Like PostgreSQL, it holds its replies back until the client sends Flush or Sync.
const server = net.createServer({ allowHalfOpen: mode === "dead-goodbye" }, (socket) => {
  logins++;
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
  let startup = true;
  let buffer: Buffer = Buffer.alloc(0);
  let statement = "";
  let transaction = "I";
  let stalled = false;
  let replies: Buffer[] = [];
  let work = Promise.resolve();

  function flush() {
    if (socket.writable) socket.write(Buffer.concat(replies));
    replies = [];
    if (statement.includes("freeze")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, FREEZE_MS);
  }

  async function execute() {
    if (statement.includes("reset")) socket.resetAndDestroy();
    if (statement.includes("hold")) stalled = true;
    if (stalled || socket.destroyed) return;
    if (statement.includes("slow")) await sleep(LONGER_THAN_STALL_MS);
    const verb = statement.trim().split(/\s+/)[0].toUpperCase();
    if (verb === "BEGIN") transaction = "T";
    if (verb === "COMMIT" || verb === "ROLLBACK") transaction = "I";
    if (statement.includes("partial")) {
      replies.push(row, row, frame("E", Buffer.from("SERROR\0VERROR\0C22012\0Mdivision by zero\0\0")));
      return;
    }
    if (verb === "SELECT" && !statement.includes("pg_catalog")) replies.push(row);
    replies.push(frame("C", Buffer.from(`${verb}\0`)));
  }

  function stallsFirst(mark: string) {
    if (mode !== mark || stalledOnce) return false;
    stalledOnce = true;
    return true;
  }

  async function handle(type: string, body: Buffer) {
    if (stalled || silent.has(socket)) return;
    if (type === "P") {
      statement = body.toString().split("\0")[1];
      const catalog = statement.includes("pg_catalog");
      if (!catalog) received.push(statement);
      stalled = statement.includes("stall_parse") || (catalog && stallsFirst("catalog"));
      replies.push(frame("1"));
    } else if (type === "D") {
      const parameters = (statement.match(/\$\d/g) ?? []).length;
      replies.push(
        frame("t", Buffer.concat([int16(parameters), ...Array.from({ length: parameters }, () => int32(25))])),
      );
      replies.push(columns);
    } else if (type === "B") {
      stalled = statement.includes("stall_bind");
      replies.push(frame("2"));
    } else if (type === "E") {
      await execute();
    } else if (type === "Q") {
      statement = body.toString().replace("\0", "");
      received.push(statement);
      simple.push(statement);
      stalled = statement.includes("stall_") || (statement.startsWith("begin") && stallsFirst("begin"));
      if (statement.startsWith("select")) replies.push(columns);
      await execute();
      if (stalled) return;
      replies.push(frame("Z", Buffer.from(transaction)));
      flush();
    } else if (type === "H") {
      flush();
    } else if (type === "S") {
      replies.push(frame("Z", Buffer.from(transaction)));
      flush();
    } else if (type === "X" && mode === "dead-goodbye") {
      // Never closes its side. The client has to stop waiting for that.
      silent.add(socket);
      sockets.delete(socket);
    } else if (type === "X") {
      socket.end();
    }
  }

  socket.on("error", () => socket.destroy());
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, typeof chunk === "string" ? Buffer.from(chunk) : chunk]);
    if (startup) {
      if (buffer.length < 4 || buffer.length < buffer.readInt32BE(0)) return;
      if (buffer.readInt32BE(4) === CANCEL_REQUEST) {
        socket.destroy();
        return;
      }
      buffer = buffer.subarray(buffer.readInt32BE(0));
      startup = false;
      if (closeLogins) {
        socket.end();
        return;
      }
      if (refuseLogins) {
        socket.end(frame("E", Buffer.from("SFATAL\0VFATAL\0C53300\0Mtoo many clients\0\0")));
        return;
      }
      socket.write(Buffer.concat([frame("R", int32(0)), frame("Z", Buffer.from("I"))]));
    }
    while (buffer.length >= 5) {
      const length = buffer.readInt32BE(1);
      if (buffer.length < length + 1) return;
      const type = String.fromCharCode(buffer[0]);
      const body = Buffer.from(buffer.subarray(5, length + 1));
      buffer = buffer.subarray(length + 1);
      work = work.then(() => handle(type, body));
    }
  });
});

await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Missing local fixture port");
const options = {
  host: "127.0.0.1",
  port: address.port,
  user: "fixture",
  database: "fixture",
  password: "fixture",
  ssl: false,
  prepare: false,
  max: 3,
  stall_timeout: STALL_TIMEOUT_SECONDS,
};
const sql = postgres(options);

/** The row value, the error code, or "HANGS". */
function outcome(promise: Promise<unknown>): Promise<string> {
  const settled = promise.then(
    (value) => (Array.isArray(value) ? String(value[0]?.value) : String(value)),
    (error) => code(error),
  );
  return Promise.race([settled, sleep(HANG_MS, "HANGS", { ref: false })]);
}

// The same call Drizzle makes, also for a query without parameters.
const query = (text: string, parameters: string[] = ["x"]) => sql.unsafe(text, parameters);
const three = [1, 2, 3];
let callbackRuns = 0;

/** Opens all three connections. */
const warm = () => Promise.all(three.map((n) => query(`select warm_${n}, $1`)));

const scenarios: Record<string, () => Array<Promise<unknown>>> = {
  // Three stalls take every pool slot, so the fourth query has to wait for one to be freed.
  parse: () => [...three.map((n) => query(`select stall_parse_${n}, $1`)), query("select waiting, $1")],
  bind: () => [...three.map((n) => query(`select stall_bind_${n}, $1`)), query("select waiting, $1")],
  write: () => [query("insert stall_bind, $1")],
  slow: () => three.map((n) => query(`select slow_${n}, $1`)),
  // Without parameters, postgres.js would use the simple protocol, which has no acknowledgement.
  "no-parameters": () => [
    query("select stall_parse_1", []),
    query("select stall_bind_2", []),
    query("select stall_bind_3;", []),
    query("select waiting", []),
  ],
  "several-statements": () => [query("select one; select two", [])],
  // A connection running a query without parameters accepts more work, so the fourth query is pipelined behind it.
  pipelined: () => [...three.map((n) => query(`select slow_${n}`, [])), query("select behind, $1")],
  transaction: () => [
    sql.begin(async (tx) => {
      callbackRuns++;
      await tx.unsafe("insert first, $1", ["x"]);
      await tx.unsafe("insert stall_bind, $1", ["x"]);
    }),
  ],
  "slow-transaction": () => [
    sql.begin(async (tx) => {
      callbackRuns++;
      await tx.unsafe("select slow, $1", ["x"]);
      await sleep(LONGER_THAN_STALL_MS);
      await tx.unsafe("insert after_idle, $1", ["x"]);
      return "committed";
    }),
  ],
  begin: () => [sql.begin((tx) => tx.unsafe("select inside, $1", ["x"]))],
  catalog: () => [query("select first, $1")],
  freeze: () => [query("insert freeze, $1")],
  // With one slot, the query after the stall has to log in on the slot that stalled.
  refused: () => {
    const single = postgres({ ...options, max: 1 });
    const first = single.unsafe("select stall_bind, $1", ["x"]);
    const refused = first.catch(() => {
      refuseLogins = true;
      return single.unsafe("select refused, $1", ["x"]);
    });
    return [first, refused, refused.catch(() => single.end({ timeout: 0 }).then(() => (refuseLogins = false)))];
  },
  // Every pooled connection is dead, not only the one that reports it.
  "dead-pool": () => {
    const first = warm().then(() => {
      for (const socket of sockets) silent.add(socket);
      return query("select first, $1");
    });
    return [first, first.catch(() => query("select retry, $1"))];
  },
  // The other connections accept pipelined work, but the retry must not wait behind it.
  "busy-pool": () => {
    const ready = warm();
    let slowDone = false;
    const slow = [1, 2].map((n) =>
      ready
        .then(() => query(`select slow_${n}`, []))
        .finally(() => {
          slowDone = true;
        }),
    );
    const first = ready.then(() => query("select stall_bind, $1"));
    return [...slow, first, first.catch(() => query("select retry, $1").then(() => (slowDone ? "waited" : "fresh")))];
  },
  // The callback is still at work when its connection is gone, and nothing has reopened it.
  "transaction-cleanup": () => [
    sql.begin(async (tx) => {
      try {
        await tx.unsafe("insert stall_bind, $1", ["x"]);
      } catch (error) {
        await sleep(300);
        throw error;
      }
    }),
    sleep(LONGER_THAN_STALL_MS, "callback finished"),
  ],
  // The same, but by then other transactions have reopened the connection.
  "transaction-reused": () => {
    const stalling = sql.begin(async (tx) => {
      await tx.unsafe("insert stall_bind, $1", ["x"]).catch(() => sleep(500));
      await tx.unsafe("insert late, $1", ["x"]);
    });
    const other = (n: number) =>
      sql.begin(async (tx) => {
        await tx.unsafe(`insert other_${n}, $1`, ["x"]);
        await sleep(1000);
        await tx.unsafe(`insert more_${n}, $1`, ["x"]);
        return "committed";
      });
    return [stalling, ...three.map((n) => stalling.catch(() => other(n)))];
  },
  // One branch of a transaction fails, and the others go on after the rollback. Meanwhile
  // another transaction runs on the same connection. The last statement comes after a commit.
  "late-statement": () => {
    const single = postgres({ ...options, max: 1 });
    let late: Array<Promise<unknown>> = [];
    let committed: postgresEsm.TransactionSql;
    let startLate = (): void => undefined;
    const first = single.begin((tx) => {
      const failing = tx.unsafe("select partial, $1", ["x"]);
      const next = (text: string) => () => tx.unsafe(text, ["x"]);
      late = [
        // The second is still sent before the rollback. Its answer comes after it.
        next("select first, $1")().then(next("select second, $1")).then(next("insert late_1, $1")),
        new Promise<void>((resolve) => (startLate = resolve)).then(next("insert late_2, $1")),
      ];
      return Promise.all([failing, ...late]);
    });
    const second = first.catch(() =>
      single.begin(async (tx) => {
        committed = tx;
        await tx.unsafe("insert other, $1", ["x"]);
        startLate();
        await late[1].catch(() => undefined);
        await tx.unsafe("insert more, $1", ["x"]);
        return "committed";
      }),
    );
    const last = second.then(() => committed.unsafe("insert late_3, $1", ["x"])).finally(() => single.end());
    return [first, ...[0, 1].map((n) => first.catch(() => late[n])), second, last];
  },
  "late-reserve": () => {
    const single = postgres({ ...options, max: 1 });
    const late = single.reserve().then((reserved) => {
      reserved.release();
      return reserved.unsafe("insert late, $1", ["x"]);
    });
    return [late.finally(() => single.end())];
  },
  // The second query is cancelled while it waits behind the first. It was sent, so it gets an answer.
  cancel: () => {
    const single = postgres({ ...options, max: 1 });
    const ready = single.unsafe("select warm");
    const first = ready.then(() => single.unsafe("select slow"));
    const second = ready.then(() => {
      const cancelled = single.unsafe("select second");
      void sleep(100).then(() => cancelled.cancel());
      return cancelled;
    });
    const third = ready.then(() => single.unsafe("select third, $1", ["x"]));
    return [first, second, third.finally(() => void single.end({ timeout: 0 }))];
  },
  reserve: () => {
    const single = postgres({ ...options, max: 1 });
    const first = single.reserve().then(async (reserved) => {
      try {
        await reserved.unsafe("select stall_bind, $1", ["x"]);
      } finally {
        reserved.release();
      }
    });
    return [first, first.catch(() => single.unsafe("select after_release, $1", ["x"]).finally(() => single.end()))];
  },
  // The transaction goes on after its connection was reset. What it sends before the driver
  // notices the close must not stay behind for the next transaction on that connection.
  "reset-transaction": () => {
    const single = postgres({ ...options, max: 1 });
    let late: Promise<unknown> = Promise.resolve();
    const first = single.begin(async (tx) => {
      await tx.unsafe("select reset").catch(() => undefined);
      late = tx.unsafe("select late");
      await late;
    });
    const second = first.catch(() =>
      single.begin(async (tx) => {
        await tx.unsafe("select second_1");
        return await tx.unsafe("select second_2");
      }),
    );
    return [first, first.catch(() => late), second.finally(() => single.end())];
  },
  // All connections are reset at once, and a retry is handed one that is not closed yet.
  "reset-pool": () => {
    const held = warm().then(() => query("select hold", []));
    const retries = three.map((n) => held.catch(() => query(`select retry_${n}, $1`)));
    void sleep(300).then(() => {
      for (const socket of sockets) socket.resetAndDestroy();
    });
    return [held, ...retries.map((retry) => retry.catch(() => "rejected"))];
  },
  // The peer is gone when idle_timeout says goodbye, so it never closes its side.
  "dead-goodbye": () => {
    const idle = postgres({ ...options, idle_timeout: 1 });
    const ready = Promise.all(three.map((n) => idle.unsafe(`select warm_${n}, $1`, ["x"])));
    const next = ready.then(() => sleep(1500)).then(() => idle.unsafe("select next, $1", ["x"]));
    return [next.finally(() => void idle.end({ timeout: 0 }))];
  },
  // Only the first statement is sent. The others wait inside the transaction or reservation.
  "queued-transaction": () => {
    let queued: Array<Promise<unknown>> = [];
    const first = sql.begin(async (tx) => {
      queued = ["stall_bind", "second", "third"].map((name) => tx.unsafe(`insert ${name}, $1`, ["x"]));
      await Promise.allSettled(queued);
    });
    return [first, ...[0, 1, 2].map((n) => first.catch(() => queued[n]))];
  },
  "queued-reserve": () => {
    const single = postgres({ ...options, max: 1 });
    const reserved = single.reserve();
    return ["stall_bind", "second", "third"].map((name) =>
      reserved.then((connection) => connection.unsafe(`insert ${name}, $1`, ["x"])),
    );
  },
  // The process is suspended after the query starts and before its bytes are written.
  "freeze-before-write": () => [
    warm().then(async () => {
      const first = query("select first, $1").execute();
      await Promise.resolve();
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, FREEZE_MS);
      return await first;
    }),
  ],
  "partial-result": () => {
    const single = postgres({ ...options, max: 1 });
    const first = single.unsafe("select partial, $1", ["x"]);
    return [first, first.catch(() => single.unsafe("select next, $1", ["x"])).finally(() => single.end())];
  },
  // The second query cannot be built. It is queued behind a good one, then sent on its own.
  "bad-parameter": () => {
    const single = postgres({ ...options, max: 1 });
    const missing = [undefined] as unknown as string[];
    const ready = single.unsafe("select warm");
    const behind = [
      ready.then(() => single.unsafe("select first")),
      ready.then(() => single.unsafe("select bad, $1", missing)),
      ready.then(() => single.unsafe("select third, $1", ["x"])),
    ];
    const all = Promise.allSettled(behind);
    const alone = [
      all.then(() => single.unsafe("select bad, $1", missing)),
      all.then(() => single.unsafe("select after, $1", ["x"])),
    ];
    void Promise.allSettled(alone).then(() => single.end());
    return [...behind, ...alone];
  },
  // The server accepts the connection and closes it without an answer.
  "closed-login": () => {
    closeLogins = true;
    const single = postgres({ ...options, max: 1 });
    const first = single.unsafe("select first, $1", ["x"]);
    const attempts = first.catch(() => (logins > 1 && logins < 10 ? "a few attempts" : `${logins} attempts`));
    return [
      first,
      attempts.finally(() => (closeLogins = false)),
      attempts.then(() => single.unsafe("select next, $1", ["x"])).finally(() => single.end()),
    ];
  },
  // `end()` without a timeout, called after and during a stall.
  end: () => {
    const [after, during] = [postgres(options), postgres(options)];
    const stall = during.unsafe("select stall_bind, $1", ["x"]);
    return [
      after.unsafe("select stall_bind, $1", ["x"]).catch(() => after.end().then(() => "ended")),
      stall,
      sleep(100).then(() => during.end().then(() => "ended")),
    ];
  },
};

try {
  const giveUp = setTimeout(() => (closeLogins = false), HANG_MS);
  const outcomes = await Promise.all(scenarios[mode]().map(outcome));
  clearTimeout(giveUp);
  const recovery = await Promise.all(three.map((n) => outcome(query(`select recovery_${n}, $1`))));
  // A scenario's own pool may still be closing. A leaked connection does not go away.
  for (let wait = 0; wait < 20 && sockets.size > 3; wait++) await sleep(50);
  process.stdout.write(
    JSON.stringify({ outcomes, recovery, unhandled, received, simple, callbackRuns, openConnections: sockets.size }),
  );
} finally {
  await sql.end({ timeout: 0 });
  for (const socket of [...sockets, ...silent]) socket.destroy();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
