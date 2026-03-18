import { Hono } from "hono";

import { checkDbConnection } from "../lib/db.js";

const VERSION = process.env.APP_VERSION ?? "0.1.0";

const health = new Hono();

/**
 * GET /health — Health check endpoint.
 *
 * Returns service status, timestamp, and version.
 * Optionally checks database connectivity.
 */
health.get("/", async (c) => {
  const includeDb = c.req.query("db") === "true";
  let dbHealthy: boolean | undefined;

  if (includeDb) {
    dbHealthy = await checkDbConnection();
  }

  const status = dbHealthy === false ? "degraded" : "ok";
  const statusCode = dbHealthy === false ? 503 : 200;

  return c.json(
    {
      status,
      timestamp: new Date().toISOString(),
      version: VERSION,
      ...(includeDb ? { database: dbHealthy ? "connected" : "unreachable" } : {}),
    },
    statusCode as 200 | 503,
  );
});

export { health };
