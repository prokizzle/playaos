import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is required");
  }
  return url;
}

/** Lazily initialized Drizzle database instance */
let dbInstance: ReturnType<typeof drizzle> | null = null;

export function getDb() {
  if (!dbInstance) {
    const sql = neon(getDatabaseUrl());
    dbInstance = drizzle({ client: sql });
  }
  return dbInstance;
}

/** Check database connectivity (for health checks) */
export async function checkDbConnection(): Promise<boolean> {
  try {
    const sql = neon(getDatabaseUrl());
    await sql`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
