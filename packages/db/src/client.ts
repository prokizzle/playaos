import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";

import * as relations from "./schema/relations";
import * as schema from "./schema/schema";

const fullSchema = { ...schema, ...relations };

export type DbSchema = typeof fullSchema;

let _db: NeonDatabase<DbSchema> | undefined;

function createDb(): NeonDatabase<DbSchema> {
  const connectionString = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("NEON_DATABASE_URL or DATABASE_URL must be set");
  }

  const pool = new Pool({ connectionString });
  return drizzle(pool, { schema: fullSchema });
}

/** Lazy-initialized Drizzle client. Defers connection until first use so tests that mock `db` don't need DATABASE_URL. */
export const db = new Proxy({} as NeonDatabase<DbSchema>, {
  get(_target, prop, receiver) {
    if (!_db) _db = createDb();
    return Reflect.get(_db, prop, receiver);
  },
});
