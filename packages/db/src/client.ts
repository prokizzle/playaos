import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";

import * as relations from "./schema/relations";
import * as schema from "./schema/schema";

const fullSchema = { ...schema, ...relations };

export type DbSchema = typeof fullSchema;

let _db: NeonHttpDatabase<DbSchema> | undefined;

function createDb(): NeonHttpDatabase<DbSchema> {
  const connectionString = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("NEON_DATABASE_URL or DATABASE_URL must be set");
  }

  const client = neon(connectionString);

  return drizzle(client, { schema: fullSchema });
}

/** Lazy-initialized Drizzle client. Defers connection until first use so tests that mock `db` don't need DATABASE_URL. */
export const db = new Proxy({} as NeonHttpDatabase<DbSchema>, {
  get(_target, prop, receiver) {
    if (!_db) _db = createDb();
    return Reflect.get(_db, prop, receiver);
  },
});
