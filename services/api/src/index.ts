import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";

import { resolveCorsOrigin } from "./cors-origin";
import { errorHandler } from "./middleware/error-handler";
import { requestLogger } from "./middleware/logging";
import { requestId } from "./middleware/request-id";
import { embedAdminAnnouncements } from "./routes/embed/admin/announcements";
import { embedAdminApplications } from "./routes/embed/admin/applications";
import { embedAdminBookingTokens } from "./routes/embed/admin/booking-tokens";
import { embedAdminDues } from "./routes/embed/admin/dues";
import { embedAdminGivebutter } from "./routes/embed/admin/givebutter";
import { embedAdminMembers } from "./routes/embed/admin/members";
import { embedAdminOrg } from "./routes/embed/admin/org";
import { embedAdminScheduling } from "./routes/embed/admin/scheduling";
import { embedAdminSchedulingCalendar } from "./routes/embed/admin/scheduling-calendar";
import { embedApplications } from "./routes/embed/applications";
import { embedCommitments } from "./routes/embed/commitments";
import { embedConfig } from "./routes/embed/config";
import { embedDirectory } from "./routes/embed/directory";
import { embedDues } from "./routes/embed/dues";
import { embedMembers } from "./routes/embed/members";
import { embedSchedule } from "./routes/embed/schedule";
import { embedShifts } from "./routes/embed/shifts";
import { embedWaivers } from "./routes/embed/waivers";
import { health } from "./routes/health";
import { internalJobs } from "./routes/internal/jobs";
import { publicRouter } from "./routes/public/index";
import { status } from "./routes/status";
import { v1Router } from "./routes/v1/index";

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

app.use(
  "*",
  cors({
    origin: resolveCorsOrigin,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "x-org-host", "x-camp-key", "x-signing-token"],
    exposeHeaders: ["X-Request-Id", "X-RateLimit-Limit", "X-RateLimit-Remaining", "Retry-After"],
    credentials: true,
    // Short preflight cache (5 min) bounds how long a browser reuses a positive embed CORS
    // decision after a camp admin edits/removes an allowed origin (PLA-934). Server-side
    // authz stays authoritative, so a stale positive never leaks data — this only limits
    // CORS-decision lag. Negligible extra preflight traffic for first-party callers.
    maxAge: 300,
  }),
);

app.use("*", async (c, next) =>
  bodyLimit({
    // A 2 MiB signature PNG expands to roughly 2.7 MiB in its JSON data URL.
    maxSize:
      c.req.method === "POST" && /^\/api\/v1\/members\/documents\/[^/]+\/sign$/.test(c.req.path)
        ? 3 * 1024 * 1024
        : 256 * 1024,
    onError: (ctx) => ctx.json({ error: "Payload too large", code: "PAYLOAD_TOO_LARGE" }, 413),
  })(c, next),
);

app.onError(errorHandler);

// Health / status checks (no auth)
app.route("/health", health);
app.route("/status", status);

// Machine-only scheduled jobs, invoked by pg_cron via pg_net (PLA-1185, ADR-089).
// Outside /api/v1 so it never appears in OpenAPI or the SDK. Served through the
// dedicated app/api/internal/jobs/[job] segment for its maxDuration.
app.route("/api/internal/jobs", internalJobs);

// REST API v1
app.route("/api/v1", v1Router);

// Embed v1 routes — external camp sites (PLA-481)
app.route("/api/embed/v1/config", embedConfig);
app.route("/api/embed/v1/commitments", embedCommitments);
app.route("/api/embed/v1/applications", embedApplications);
app.route("/api/embed/v1/waivers", embedWaivers);
app.route("/api/embed/v1/members", embedMembers);
app.route("/api/embed/v1/directory", embedDirectory);
app.route("/api/embed/v1/dues", embedDues);
app.route("/api/embed/v1/shifts", embedShifts);
app.route("/api/embed/v1/admin/applications", embedAdminApplications);
app.route("/api/embed/v1/admin/members", embedAdminMembers);
app.route("/api/embed/v1/admin/announcements", embedAdminAnnouncements);
app.route("/api/embed/v1/admin/dues", embedAdminDues);
app.route("/api/embed/v1/admin/givebutter", embedAdminGivebutter);
app.route("/api/embed/v1/admin/org", embedAdminOrg);
app.route("/api/embed/v1/admin/scheduling", embedAdminScheduling);
app.route("/api/embed/v1/admin/scheduling/calendar", embedAdminSchedulingCalendar);
app.route("/api/embed/v1/admin/booking-tokens", embedAdminBookingTokens);
app.route("/api/embed/v1/schedule", embedSchedule);

// Anonymous public API surface (gift layer) — no auth, IP-rate-limited (PLA-843)
app.route("/api/public", publicRouter);

export { app };
