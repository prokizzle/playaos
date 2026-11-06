import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { SheetdbError, SheetdbNotEnabledError } from "@playa-os/portal-data/sheetdb/errors";
import { syncGoogleSheets } from "@playa-os/portal-data/sheetdb/service";

import { ValidationError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "post",
  path: "/admin/bookkeeping/sheets/sync",
  tags: ["Reports"],
  summary: "Sync all seven camp Google Sheets tabs",
  description:
    "Requires members:write and an active admin member token. Uses the camp's Vault-backed SheetDB configuration. Scope with `eventId` or `year` (ADR-132) as query params: an event exports its own participants, shelters, shift signups, dues, headcount and menu; a year with no event exports that camp year, and must be the active camp year (the annual headcount covers no other), else 400; with neither, the camp's active year, resolved the same way as `year`. An event outside the organization is 404, a year that disagrees with `eventId` is 400, and a year matching several events fails with 409 EVENT_REQUIRED before any tab is cleared. Clears and rewrites all seven tabs; partial failures name the tabs requiring repair.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      description: "Completed tab counts",
      content: {
        "application/json": {
          schema: z
            .object({
              year: z.number().int(),
              eventId: z
                .string()
                .uuid()
                .nullable()
                .openapi({ description: "The event exported, or null when a camp year was exported" }),
              tabs: z.array(z.object({ name: z.string(), rows: z.number().int() })),
            })
            .openapi("SheetdbSyncResult"),
        },
      },
    },
    400: { description: "Invalid scope", content: { "application/json": { schema: ErrorSchema } } },
    401: { description: "Authentication required", content: { "application/json": { schema: ErrorSchema } } },
    403: {
      description: "Admin/write scope required or camp export setup incomplete",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description: "Event not found in this organization",
      content: { "application/json": { schema: ErrorSchema } },
    },
    409: eventRequired409,
    502: { description: "SheetDB or partial tab failure", content: { "application/json": { schema: ErrorSchema } } },
    429: rateLimit429(ErrorSchema),
  },
});

export const sheetdbRouter = new OpenAPIHono();
sheetdbRouter.use("*", ...withApiKeyAndMember());
/**
 * Resolve the export scope after authorization. Neither param defaults to the active camp year and
 * resolves it like `?year=<active>` (ADR-132 rule 2), so an active year with several events is 409
 * before any tab is cleared; no active year is the 403 setup error. A year with no event must be
 * the active camp year: the annual Headcount tab reads the active-year-only `daily_headcount`
 * view, so any other year would clear that tab and rewrite it empty.
 */
async function exportScope(orgId: string, params: { year?: number; eventId?: string }) {
  let request = params;
  let active: { year: number } | null | undefined;
  if (params.year === undefined && params.eventId === undefined) {
    active = await getActiveYear(orgId);
    if (!active) throw new SheetdbNotEnabledError("Configure an active camp year before syncing Google Sheets");
    request = { year: active.year };
  }
  const scope = await resolveYearedEventScope(orgId, request);
  if (scope.kind === "event") return { year: scope.year, eventId: scope.event.id };
  if (active === undefined) active = await getActiveYear(orgId);
  if (active?.year !== scope.year) {
    throw new ValidationError(
      `Year ${scope.year} has no event and is not the active camp year; the annual export covers only the active year`,
      { year: "Not the active camp year" },
    );
  }
  return { year: scope.year };
}

sheetdbRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    requireAdminMember(c);
    try {
      const scope = await exportScope(orgId, c.req.valid("query"));
      return c.json(await syncGoogleSheets(orgId, scope), 200);
    } catch (error) {
      if (error instanceof SheetdbNotEnabledError)
        return c.json({ error: error.message, code: "SHEETDB_NOT_ENABLED" }, 403);
      if (error instanceof SheetdbError) return c.json({ error: error.message, code: "SHEETDB_SYNC_FAILED" }, 502);
      throw error;
    }
  },
  rejectInvalidScopeParams,
);
