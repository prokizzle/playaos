import postgresEsm from "postgres";

import { createRequire } from "node:module";
import net from "node:net";

const postgres: typeof postgresEsm =
  process.argv[2] === "cjs" ? createRequire(import.meta.url)("postgres") : postgresEsm;
const mode = process.argv[3];
const sockets = new Set<net.Socket>();
const unhandled: string[] = [];
const queries: string[] = [];
let connections = 0;
let failed = false;

function code(error: unknown): string {
  return error instanceof Error && "code" in error ? String(error.code) : String(error);
}

process.on("unhandledRejection", (error) => unhandled.push(code(error)));

function frame(type: string, body: Buffer) {
  const size = Buffer.alloc(4);
  size.writeInt32BE(body.length + 4);
  return Buffer.concat([Buffer.from(type), size, body]);
}

const ready = frame("Z", Buffer.from("I"));
const error = frame("E", Buffer.from("SERROR\0VERROR\0C57014\0Mcanceling statement due to statement timeout\0\0"));

function rows(columns: Array<{ name: string; oid: number }>, values: string[]) {
  const count = Buffer.alloc(2);
  count.writeUInt16BE(columns.length);
  const fields = columns.map(({ name, oid }) => {
    const info = Buffer.alloc(18);
    info.writeUInt32BE(oid, 6);
    info.writeInt16BE(-1, 10);
    info.writeInt32BE(-1, 12);
    return Buffer.concat([Buffer.from(`${name}\0`), info]);
  });
  const cells = values.map((value) => {
    const text = Buffer.from(value);
    const length = Buffer.alloc(4);
    length.writeInt32BE(text.length);
    return Buffer.concat([length, text]);
  });
  return Buffer.concat([
    frame("1", Buffer.alloc(0)),
    frame("t", Buffer.alloc(2)),
    frame("T", Buffer.concat([count, ...fields])),
    frame("2", Buffer.alloc(0)),
    frame("D", Buffer.concat([count, ...cells])),
    frame("C", Buffer.from("SELECT 1\0")),
    ready,
  ]);
}

// A local PostgreSQL wire peer: only catalog discovery can fail; application
// queries always succeed. No real database, credentials, or Docker are used.
const server = net.createServer((socket) => {
  connections++;
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
  let startup = true;
  let buffer: Buffer = Buffer.alloc(0);
  let query = "";
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, typeof chunk === "string" ? Buffer.from(chunk) : chunk]);
    if (startup) {
      if (buffer.length < 4 || buffer.length < buffer.readInt32BE(0)) return;
      buffer = buffer.subarray(buffer.readInt32BE(0));
      startup = false;
      socket.write(Buffer.concat([frame("R", Buffer.alloc(4)), ready]));
    }
    while (buffer.length >= 5) {
      const length = buffer.readInt32BE(1);
      if (buffer.length < length + 1) return;
      const type = String.fromCharCode(buffer[0]);
      const body = buffer.subarray(5, length + 1);
      buffer = buffer.subarray(length + 1);
      if (type === "P") {
        query = body.toString().split("\0")[1];
        queries.push(query);
      }
      if (type === "S") {
        const catalog = query.includes("pg_catalog.pg_type");
        if (catalog && mode !== "success" && !failed) {
          failed = true;
          socket.write(Buffer.concat([error, ready]));
        } else if (catalog) {
          socket.write(
            rows(
              [
                { name: "oid", oid: 26 },
                { name: "typarray", oid: 26 },
              ],
              ["25", "1009"],
            ),
          );
        } else {
          socket.write(rows([{ name: "items", oid: 1009 }], ['{alpha,"beta,gamma"}']));
        }
      }
      if (type === "X") socket.end();
    }
  });
});

await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Missing local fixture port");
const sql = postgres({
  host: "127.0.0.1",
  port: address.port,
  user: "fixture",
  database: "fixture",
  password: "fixture",
  ssl: false,
  prepare: false,
  max: 1,
  connect_timeout: 2,
});

const query = () => sql`select '{alpha,"beta,gamma"}'::text[] as items`;
const outcomes: Array<string | unknown[]> = [];
try {
  if (mode === "reserve") {
    try {
      const reserved = await sql.reserve();
      reserved.release();
      outcomes.push("reserved");
    } catch (error) {
      outcomes.push(code(error));
    }
  } else {
    const run = () =>
      query().then(
        (rows) => outcomes.push(rows[0].items),
        (error) => outcomes.push(code(error)),
      );
    await (mode === "queued" ? Promise.all([run(), run()]) : run());
  }
  const recovery = await query();
  await new Promise((resolve) => setTimeout(resolve, 25));
  process.stdout.write(
    JSON.stringify({
      outcomes,
      recovery: recovery[0].items,
      unhandled,
      connections,
      catalogQueries: queries.filter((query) => query.includes("pg_catalog.pg_type")).length,
    }),
  );
} finally {
  await sql.end({ timeout: 1 });
  for (const socket of sockets) socket.destroy();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
