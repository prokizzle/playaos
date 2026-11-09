import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dbAdmin } from "@playa-os/db/client";
import { givebutterWidgets } from "@playa-os/db/schema";
import { requireFinanceProfile } from "@playa-os/portal-data/payments/admin";
import { SettingsError } from "@playa-os/portal-data/settings/admin";
import {
  getAdminWidgets,
  updateAdminWidget,
  widgetOperationSchema,
} from "@playa-os/portal-data/settings/givebutter-widgets-admin";
import { and, eq } from "drizzle-orm";

import { ConflictError, NotFoundError } from "../../lib/errors";
import {
  eventReadOnlyOrForbidden403,
  eventRequiredOrConflict409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolvePaymentScope,
  resolvePaymentWriteScope,
} from "../../lib/event-scope";
import { assertRowEventWritable } from "../../lib/event-writable";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { paymentOperation } from "./payments-admin";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const errors = { 400: rejected, 401: rejected, 403: rejected, 404: rejected, 409: rejected, 429: rateLimit429(error) };
const scopedErrors = { ...errors, 409: eventRequiredOrConflict409(error, "Request rejected") };
const SCOPE_NOTE =
  "Scoped with `eventId` or `year` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED. An event has its own widgets (stored with no year); a year has its annual widgets (no event).";
const row = z.object({
  year: z.number(),
  eventId: z.string().uuid().nullable().openapi({ description: "The event read, or null on the annual path" }),
  widgets: z.array(
    z.object({
      id: z.string(),
      category: z.string(),
      tierKey: z.string(),
      widgetId: z.string(),
      label: z.string().nullable(),
      isActive: z.boolean(),
      year: z.number().nullable(),
    }),
  ),
});
const get = createRoute({
  method: "get",
  path: "/admin/givebutter-widgets",
  tags: ["Givebutter widgets"],
  summary: "Read payment widget configuration for an event or year",
  description: SCOPE_NOTE,
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: { 200: { description: "Widgets", content: { "application/json": { schema: row } } }, ...scopedErrors },
});
const post = createRoute({
  method: "post",
  path: "/admin/givebutter-widgets",
  tags: ["Givebutter widgets"],
  summary: "Create, delete, or toggle a payment widget",
  description: `\`upsert\` writes into the scope sent as \`eventId\` or \`year\`. ${SCOPE_NOTE} \`delete\` and \`toggle\` act on one widget by id. An archived event's widgets are read-only: 403 EVENT_READ_ONLY.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: widgetOperationSchema } } } },
  responses: {
    200: { description: "Saved", content: { "application/json": { schema: z.object({ success: z.literal(true) }) } } },
    ...scopedErrors,
    403: eventReadOnlyOrForbidden403(error, "Request rejected"),
  },
});
type WidgetOperation = Parameters<typeof updateAdminWidget>[1];
type WidgetScope = Parameters<typeof updateAdminWidget>[2];

/**
 * Refuse a widget write on an archived event (ADR-128/132), as the portal does (.11.2.32). The
 * payment resolver never refuses one, so an upsert checks its resolved scope here; delete and toggle
 * check the widget's own event. A missing widget passes and stays the operation's own 404. A
 * pre-check on `dbAdmin`, not a lock.
 */
async function assertWidgetWritable(orgId: string, operation: WidgetOperation, scope: WidgetScope): Promise<void> {
  if (operation.action === "upsert") return assertRowEventWritable(dbAdmin, orgId, scope?.eventId ?? null);
  const [widget] = await dbAdmin
    .select({ eventId: givebutterWidgets.eventId })
    .from(givebutterWidgets)
    .where(and(eq(givebutterWidgets.orgId, orgId), eq(givebutterWidgets.id, operation.id)))
    .limit(1);
  if (widget) await assertRowEventWritable(dbAdmin, orgId, widget.eventId);
}
function reject(error: unknown): never {
  if (error instanceof SettingsError) {
    if (error.code === "not_found") throw new NotFoundError(error.message);
    throw new ConflictError(error.message);
  }
  throw error;
}
export const givebutterWidgetsAdminRouter = new OpenAPIHono();
givebutterWidgetsAdminRouter.use("*", ...withApiKeyAndMember());
givebutterWidgetsAdminRouter.openapi(
  get,
  async (c) => {
    const { orgId } = requireApiScope(c, "dues:read");
    const actor = requireAdminMember(c);
    await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
    const scope = await resolvePaymentScope(orgId, c.req.valid("query"));
    try {
      return c.json(await getAdminWidgets(orgId, scope), 200);
    } catch (error) {
      return reject(error);
    }
  },
  rejectInvalidScopeParams,
);
givebutterWidgetsAdminRouter.openapi(post, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  const actor = requireAdminMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
  const operation = c.req.valid("json");
  const scope = operation.action === "upsert" ? await resolvePaymentWriteScope(orgId, operation) : undefined;
  await assertWidgetWritable(orgId, operation, scope);
  try {
    return c.json(await updateAdminWidget(orgId, operation, scope), 200);
  } catch (error) {
    return reject(error);
  }
});
