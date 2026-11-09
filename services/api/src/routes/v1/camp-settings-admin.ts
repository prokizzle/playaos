import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dbAdmin } from "@playa-os/db/client";
import { requireFinanceProfile } from "@playa-os/portal-data/payments/admin";
import {
  getAdminCampSettings,
  letterheadSchema,
  SettingsError,
  settingsOperationSchema,
  updateAdminCampSettings,
} from "@playa-os/portal-data/settings/admin";

import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors";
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
  "Fee tiers are scoped with `eventId` or `year` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED. An event reads its own tiers; a year reads its annual tiers (no event). Slot limits, reminders and the contract letterhead are organization-wide.";
const snapshot = z
  .object({
    year: z.number(),
    eventId: z.string().uuid().nullable().openapi({ description: "The event read, or null on the annual path" }),
    slotLimits: z.record(z.string(), z.number()),
    feeTiers: z.array(z.object({ id: z.string(), name: z.string(), displayName: z.string(), amount: z.string() })),
    reminders: z.array(z.object({ type: z.string(), enabled: z.boolean() })),
    contract: letterheadSchema,
  })
  .openapi("AdminCampSettings");
const get = createRoute({
  method: "get",
  path: "/admin/camp-settings",
  tags: ["Organization"],
  summary: "Read operational camp settings",
  description: SCOPE_NOTE,
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { description: "Settings", content: { "application/json": { schema: snapshot } } },
    ...scopedErrors,
  },
});
const post = createRoute({
  method: "post",
  path: "/admin/camp-settings",
  tags: ["Organization"],
  summary: "Update scoped fee, shelter, reminder, or contract settings",
  description: `A \`fee_tier\` edit takes \`eventId\` or \`year\` like the read, and the tier must be in that scope (404 otherwise). An archived event's fee tiers are read-only: 403 EVENT_READ_ONLY. ${SCOPE_NOTE}`,
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: settingsOperationSchema } } } },
  responses: {
    200: { description: "Saved", content: { "application/json": { schema: z.object({ success: z.literal(true) }) } } },
    ...scopedErrors,
    403: eventReadOnlyOrForbidden403(error, "Request rejected"),
  },
});
function reject(error: unknown): never {
  if (error instanceof SettingsError) {
    if (error.code === "not_found") throw new NotFoundError(error.message);
    throw new ConflictError(error.message);
  }
  throw error;
}
export const campSettingsAdminRouter = new OpenAPIHono();
campSettingsAdminRouter.use("*", ...withApiKeyAndMember());
campSettingsAdminRouter.openapi(
  get,
  async (c) => {
    const { orgId } = requireApiScope(c, "org:read");
    requireAdminMember(c);
    const scope = await resolvePaymentScope(orgId, c.req.valid("query"));
    try {
      return c.json(await getAdminCampSettings(orgId, scope), 200);
    } catch (error) {
      return reject(error);
    }
  },
  rejectInvalidScopeParams,
);
campSettingsAdminRouter.openapi(post, async (c) => {
  const operation = c.req.valid("json");
  const actor = requireAdminMember(c);
  const apiScope =
    operation.action === "slot_limits"
      ? "members:write"
      : operation.action === "fee_tier"
        ? "dues:write"
        : operation.action === "reminder"
          ? "emails:write"
          : "documents:write";
  const { orgId } = requireApiScope(c, apiScope);
  if (operation.action === "fee_tier") await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
  if ((operation.action === "contract" || operation.action === "reminder") && actor.role !== "super_admin")
    throw new ForbiddenError("Super admin access required");
  const scope = operation.action === "fee_tier" ? await resolvePaymentWriteScope(orgId, operation) : undefined;
  // The payment resolver never refuses an archived event (reconciliation stays open), but a fee tier
  // edit is configuration: refuse it on an archived event (ADR-128/132). A pre-check on `dbAdmin`.
  if (scope) await assertRowEventWritable(dbAdmin, orgId, scope.eventId ?? null);
  try {
    return c.json(await updateAdminCampSettings(orgId, actor.profileId, operation, scope), 200);
  } catch (error) {
    return reject(error);
  }
});
