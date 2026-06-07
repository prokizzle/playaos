import { trpcServer } from "@hono/trpc-server";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";

import { errorHandler } from "./middleware/error-handler";
import { requestLogger } from "./middleware/logging";
import { requestId } from "./middleware/request-id";
import { embedAdminAnnouncements } from "./routes/embed/admin/announcements";
import { embedAdminApplications } from "./routes/embed/admin/applications";
import { embedAdminBookingTokens } from "./routes/embed/admin/booking-tokens";
import { embedAdminDues } from "./routes/embed/admin/dues";
import { embedAdminMembers } from "./routes/embed/admin/members";
import { embedAdminOrg } from "./routes/embed/admin/org";
import { embedAdminScheduling } from "./routes/embed/admin/scheduling";
import { embedAdminSchedulingCalendar } from "./routes/embed/admin/scheduling-calendar";
import { embedApplications } from "./routes/embed/applications";
import { embedConfig } from "./routes/embed/config";
import { embedMembers } from "./routes/embed/members";
import { embedSchedule } from "./routes/embed/schedule";
import { embedShifts } from "./routes/embed/shifts";
import { embedWaivers } from "./routes/embed/waivers";
import { health } from "./routes/health";
import { status } from "./routes/status";
import { v1Router } from "./routes/v1/index";
import { webhookDb } from "./routes/webhooks/db";
import { createContext } from "./trpc/context";
import { appRouter } from "./trpc/router";

/** Hono app — entry point for the API service */
const app = new Hono();

// requestId MUST be the first middleware so every downstream layer
// (cors, body-limit, the structured logger, the error handler) sees the id.
app.use("*", requestId());

// Structured request logger goes BEFORE cors + body-limit so it captures
// requests those middleware short-circuit on (CORS preflight OPTIONS, 413
// payload-too-large). Goal: one structured log line per request, no gaps.
// See ./middleware/logging.ts.
app.use("*", requestLogger());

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
    allowHeaders: ["Content-Type", "Authorization", "x-org-host", "x-camp-key"],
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

// Global error handler
app.onError(errorHandler);

// Health / status checks (no auth)
app.route("/health", health);
app.route("/status", status);
app.route("/api/webhooks/db", webhookDb);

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

// Embed v1 routes — external camp sites (PLA-481)
app.route("/api/embed/v1/config", embedConfig);
app.route("/api/embed/v1/applications", embedApplications);
app.route("/api/embed/v1/waivers", embedWaivers);
app.route("/api/embed/v1/members", embedMembers);
app.route("/api/embed/v1/shifts", embedShifts);
app.route("/api/embed/v1/admin/applications", embedAdminApplications);
app.route("/api/embed/v1/admin/members", embedAdminMembers);
app.route("/api/embed/v1/admin/announcements", embedAdminAnnouncements);
app.route("/api/embed/v1/admin/dues", embedAdminDues);
app.route("/api/embed/v1/admin/org", embedAdminOrg);
app.route("/api/embed/v1/admin/scheduling", embedAdminScheduling);
app.route("/api/embed/v1/admin/scheduling/calendar", embedAdminSchedulingCalendar);
app.route("/api/embed/v1/admin/booking-tokens", embedAdminBookingTokens);
app.route("/api/embed/v1/schedule", embedSchedule);

export type { AppRouter } from "./trpc/router";
export { app };
