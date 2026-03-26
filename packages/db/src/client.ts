import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as relations from "./schema/relations";
import * as schema from "./schema/schema";

const fullSchema = { ...schema, ...relations };

export type DbSchema = typeof fullSchema;

let _db: PostgresJsDatabase<DbSchema> | undefined;

function createDb(): PostgresJsDatabase<DbSchema> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set");
  }

  const client = postgres(connectionString, { prepare: false });
  return drizzle(client, { schema: fullSchema });
}

/** Lazy-initialized Drizzle client. Defers connection until first use so tests that mock `db` don't need DATABASE_URL. */
export const db = new Proxy({} as PostgresJsDatabase<DbSchema>, {
  get(_target, prop, receiver) {
    if (!_db) _db = createDb();
    return Reflect.get(_db, prop, receiver);
  },
});
