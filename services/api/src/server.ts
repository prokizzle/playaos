import { serve } from "@hono/node-server";

import { app } from "./index.js";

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

// Graceful shutdown
function shutdown(signal: string) {
  // biome-ignore lint/suspicious/noConsole: intentional shutdown logging
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  server.close(() => {
    // biome-ignore lint/suspicious/noConsole: intentional shutdown logging
    console.log("Server closed.");
    process.exit(0);
  });

  // Force exit after 10 seconds
  setTimeout(() => {
    // biome-ignore lint/suspicious/noConsole: intentional shutdown logging
    console.error("Forced shutdown after timeout.");
    process.exit(1);
  }, 10000);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
