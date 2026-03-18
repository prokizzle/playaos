import { neon } from "@neondatabase/serverless";
import * as schema from "@playa-os/db/schema";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";

/**
 * Drizzle client for Lambda trigger functions.
 *
 * Lambda cold starts create a new connection; warm invocations reuse it.
 * Neon's HTTP driver is ideal for Lambda because it's stateless (no persistent
 * TCP connection to manage), so there's no connection pool leak risk.
 */

let _db: NeonHttpDatabase<typeof schema> | undefined;

export function getDb(): NeonHttpDatabase<typeof schema> {
  if (!_db) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL environment variable is required");
    }
    const client = neon(connectionString);
    _db = drizzle(client, { schema });
  }
  return _db;
}
