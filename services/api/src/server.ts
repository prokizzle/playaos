import { serve } from "@hono/node-server";

import { app } from "./index.js";
// Side-effect import: initializes Sentry at process start so the Railway/
// Docker long-running entry participates in the same instrumentation as
// the Vercel handler-entry.ts cold start.
import { flush as flushSentry } from "./lib/sentry.js";

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? "0.0.0.0";

// biome-ignore lint/suspicious/noConsole: intentional startup logging
console.log(`Starting PlayaOS API server on ${HOST}:${PORT}`);

const server = serve(
  {
    fetch: app.fetch,
    port: PORT,
    hostname: HOST,
  },
  (info) => {
    // biome-ignore lint/suspicious/noConsole: intentional startup logging
    console.log(`PlayaOS API running at http://${HOST}:${info.port}`);
    // biome-ignore lint/suspicious/noConsole: intentional startup logging
    console.log(`  Health: http://${HOST}:${info.port}/health`);
    // biome-ignore lint/suspicious/noConsole: intentional startup logging
    console.log(`  tRPC:   http://${HOST}:${info.port}/trpc`);
    // biome-ignore lint/suspicious/noConsole: intentional startup logging
    console.log(`  REST:   http://${HOST}:${info.port}/api/v1`);
  },
);

// Graceful shutdown — promisified so the Sentry flush is reliably awaited
// before process.exit. Passing an async callback to server.close() returns
// the callback's promise to nothing, so unhandled rejections could escape
// and process.exit() could run before flush() resolved.
async function shutdown(signal: string) {
  // biome-ignore lint/suspicious/noConsole: intentional shutdown logging
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);

  const forceTimer = setTimeout(async () => {
    // biome-ignore lint/suspicious/noConsole: intentional shutdown logging
    console.error("Forced shutdown after timeout.");
    await flushSentry(1000);
    process.exit(1);
  }, 10000);

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    // biome-ignore lint/suspicious/noConsole: intentional shutdown logging
    console.log("Server closed.");
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: intentional shutdown logging
    console.error("Server close error", err);
  }

  // Flush pending Sentry events so SIGTERM doesn't drop the last in-flight
  // 500s. No-ops when SENTRY_DSN is unset.
  await flushSentry(2000);
  clearTimeout(forceTimer);
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
