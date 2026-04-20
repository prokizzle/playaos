import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is required");
  }
  return url;
}

/** Lazily initialized postgres-js client */
let sql: ReturnType<typeof postgres> | null = null;

function getSql() {
  if (!sql) {
    sql = postgres(getDatabaseUrl(), { prepare: false });
  }
  return sql;
}

/** Lazily initialized Drizzle database instance */
let dbInstance: PostgresJsDatabase | null = null;

export function getDb() {
  if (!dbInstance) {
    dbInstance = drizzle(getSql());
  }
  return dbInstance;
}

/** Check database connectivity (for health checks) */
export async function checkDbConnection(): Promise<boolean> {
  try {
    await getSql()`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
