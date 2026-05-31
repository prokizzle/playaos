import { trpcServer } from "@hono/trpc-server";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { errorHandler } from "./middleware/error-handler.js";
import { health } from "./routes/health.js";
import { status } from "./routes/status.js";
import { v1Router } from "./routes/v1/index.js";
import { createContext } from "./trpc/context.js";
import { appRouter } from "./trpc/router.js";

/** Hono app — entry point for the API service */
const app = new Hono();

// Global middleware
app.use(
  "*",
  cors({
    origin: (origin) => {
      if (!origin) return "*";
      // Allow playaos.app subdomains, org-scoped Vercel previews, localhost for dev
      if (
        origin.endsWith(".playaos.app") ||
        origin === "https://playaos.app" ||
        origin.endsWith("-feeling-mindful.vercel.app") ||
        origin.startsWith("http://localhost") ||
        origin.startsWith("https://localhost") ||
        origin.startsWith("http://127.0.0.1") ||
        origin.startsWith("https://127.0.0.1")
      ) {
        return origin;
      }
      return "";
    },
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "x-org-host"],
    exposeHeaders: ["X-Request-Id"],
    credentials: true,
    maxAge: 86400,
  }),
);

app.use(
  "*",
  bodyLimit({
    maxSize: 256 * 1024,
    onError: (c) => c.json({ error: "Payload too large", code: "PAYLOAD_TOO_LARGE" }, 413),
  }),
);

app.use("*", logger());

// Global error handler
app.onError(errorHandler);

// Health check (no auth)
app.route("/health", health);
app.route("/status", status);

// tRPC mount
app.use(
  "/trpc/*",
  trpcServer({
    router: appRouter,
    createContext,
  }),
);

// REST API v1
app.route("/api/v1", v1Router);

export type { AppRouter } from "./trpc/router.js";
export { app };
