import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dbAdmin } from "@playa-os/db/client";
import { requireFinanceProfile } from "@playa-os/portal-data/payments/admin";
import { SettingsError } from "@playa-os/portal-data/settings/admin";
import {
  catalogOperationSchema,
  getAdminGivebutterCatalog,
  updateAdminGivebutterCatalog,
} from "@playa-os/portal-data/settings/givebutter-catalog-admin";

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
  "The Base Dues tier is scoped with `eventId` or `year` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED. An event uses its own active `base_dues` tier; a year its annual one (no event). The cached campaigns and items are organization-wide.";
const row = z.object({
  campaigns: z.array(z.object({ id: z.number(), title: z.string(), status: z.string(), lastSyncedAt: z.string() })),
  items: z.array(
    z.object({ id: z.number(), campaignId: z.number(), name: z.string(), price: z.number(), active: z.boolean() }),
  ),
  activeTier: z.object({ tier: z.literal("base_dues"), campaignId: z.number(), itemId: z.number() }).nullable(),
});
const get = createRoute({
  method: "get",
  path: "/admin/givebutter-catalog",
  tags: ["Givebutter catalog"],
  summary: "Read cached campaigns and exact Base Dues provider item",
  description: SCOPE_NOTE,
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: { 200: { description: "Catalog", content: { "application/json": { schema: row } } }, ...scopedErrors },
});
const post = createRoute({
  method: "post",
  path: "/admin/givebutter-catalog",
  tags: ["Givebutter catalog"],
  summary: "Sync the catalog or select the Base Dues provider item",
  description: `\`set_active_tier\` maps the item onto the Base Dues tier in the scope sent as \`eventId\` or \`year\`; an archived event is read-only (403 EVENT_READ_ONLY). ${SCOPE_NOTE} \`sync\` takes no scope.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: catalogOperationSchema } } } },
  responses: {
    200: {
      description: "Saved",
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean().optional(),
            campaigns: z.number().optional(),
            items: z.number().optional(),
          }),
        },
      },
    },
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
export const givebutterCatalogAdminRouter = new OpenAPIHono();
givebutterCatalogAdminRouter.use("*", ...withApiKeyAndMember());
givebutterCatalogAdminRouter.openapi(
  get,
  async (c) => {
    const { orgId } = requireApiScope(c, "dues:read");
    const actor = requireAdminMember(c);
    await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
    const scope = await resolvePaymentScope(orgId, c.req.valid("query"));
    try {
      return c.json(await getAdminGivebutterCatalog(orgId, scope), 200);
    } catch (error) {
      return reject(error);
    }
  },
  rejectInvalidScopeParams,
);
givebutterCatalogAdminRouter.openapi(post, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  const actor = requireAdminMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
  const operation = c.req.valid("json");
  const scope = operation.action === "set_active_tier" ? await resolvePaymentWriteScope(orgId, operation) : undefined;
  // The payment resolver never refuses an archived event; a tier mapping is configuration, so refuse
  // it here (ADR-128/132). A pre-check on `dbAdmin`.
  if (scope) await assertRowEventWritable(dbAdmin, orgId, scope.eventId ?? null);
  try {
    return c.json(await updateAdminGivebutterCatalog(orgId, operation, scope), 200);
  } catch (error) {
    return reject(error);
  }
});
