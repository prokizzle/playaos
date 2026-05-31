import { Hono } from "hono";

import { checkDbConnection } from "../lib/db.js";

const VERSION = process.env.APP_VERSION ?? "0.1.0";

const status = new Hono();

status.get("/", async (c) => {
  const dbHealthy = await checkDbConnection();

  const statusCode = dbHealthy ? 200 : 503;

  return c.json(
    {
      status: dbHealthy ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      service: "playa-os-api",
      version: VERSION,
      environment: process.env.NODE_ENV ?? "development",
      checks: {
        database: dbHealthy ? "connected" : "unreachable",
      },
    },
    statusCode as 200 | 503,
  );
});

export { status };
