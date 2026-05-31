import { Hono } from "hono";

import { checkDbConnection } from "../lib/db.js";

// Prefer the Vercel-injected commit SHA so a deployed function reports the
// exact code it's running. Fall back to APP_VERSION for non-Vercel runtimes
// (railway, local server.ts) and a literal default for unit tests.
// `||` not `??`: an empty-string env var (which Vercel can produce when the
// build context lacks a git SHA) must fall through to APP_VERSION rather
// than be reported as `version: ""`.
const COMMIT_SHA = process.env.VERCEL_GIT_COMMIT_SHA || undefined;
const VERSION = COMMIT_SHA || process.env.APP_VERSION || "0.1.0";
// 7-char short SHAs match `git log --abbrev-commit` and what GitHub renders —
// the field is for human eyeballs in the JSON response. Full SHA goes in
// `commitSha` alongside it.
const SHORT_VERSION = COMMIT_SHA ? VERSION.slice(0, 7) : VERSION;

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
      version: SHORT_VERSION,
      commitSha: COMMIT_SHA ?? null,
      ...(includeDb ? { database: dbHealthy ? "connected" : "unreachable" } : {}),
    },
    statusCode as 200 | 503,
  );
});

export { health };
