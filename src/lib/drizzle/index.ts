import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";

import * as schema from "./schema/schema";

let _db: NeonHttpDatabase<typeof schema> | undefined;

function createDb(): NeonHttpDatabase<typeof schema> {
  const connectionString = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("NEON_DATABASE_URL or DATABASE_URL must be set");
  }

  const client = neon(connectionString);

  return drizzle(client, { schema });
}

/** Lazy-initialized Drizzle client. Defers connection until first use so tests that mock `db` don't need DATABASE_URL. */
export const db = new Proxy({} as NeonHttpDatabase<typeof schema>, {
  get(_target, prop, receiver) {
    if (!_db) _db = createDb();
    return Reflect.get(_db, prop, receiver);
  },
});
