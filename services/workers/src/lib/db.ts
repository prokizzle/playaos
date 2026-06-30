import * as schema from "@playa-os/db/schema";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

/**
 * Drizzle client for worker functions.
 *
 * Uses postgres.js with prepare: false for Supabase Supavisor pooler compatibility.
 * Lambda cold starts create a new connection; warm invocations reuse the cached client.
 */

let _db: PostgresJsDatabase<typeof schema> | undefined;

export function getDb(): PostgresJsDatabase<typeof schema> {
  if (!_db) {
    const connectionString = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL or POSTGRES_URL environment variable is required");
    }
    const client = postgres(connectionString, { prepare: false });
    _db = drizzle(client, { schema });
  }
  return _db;
}
