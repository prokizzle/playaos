import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { requireFinanceProfile } from "@playa-os/portal-data/payments/admin";
import {
  getAdminCampSettings,
  letterheadSchema,
  SettingsError,
  settingsOperationSchema,
  updateAdminCampSettings,
} from "@playa-os/portal-data/settings/admin";

import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { paymentOperation } from "./payments-admin";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const errors = { 400: rejected, 401: rejected, 403: rejected, 404: rejected, 409: rejected, 429: rateLimit429(error) };
const snapshot = z
  .object({
    year: z.number(),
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
  security: [{ apiKey: [], memberToken: [] }],
  responses: { 200: { description: "Settings", content: { "application/json": { schema: snapshot } } }, ...errors },
});
const post = createRoute({
  method: "post",
  path: "/admin/camp-settings",
  tags: ["Organization"],
  summary: "Update scoped fee, shelter, reminder, or contract settings",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: settingsOperationSchema } } } },
  responses: {
    200: { description: "Saved", content: { "application/json": { schema: z.object({ success: z.literal(true) }) } } },
    ...errors,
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
campSettingsAdminRouter.openapi(get, async (c) => {
  const { orgId } = requireApiScope(c, "org:read");
  requireAdminMember(c);
  try {
    return c.json(await getAdminCampSettings(orgId), 200);
  } catch (error) {
    return reject(error);
  }
});
campSettingsAdminRouter.openapi(post, async (c) => {
  const operation = c.req.valid("json");
  const actor = requireAdminMember(c);
  const scope =
    operation.action === "slot_limits"
      ? "members:write"
      : operation.action === "fee_tier"
        ? "dues:write"
        : operation.action === "reminder"
          ? "emails:write"
          : "documents:write";
  const { orgId } = requireApiScope(c, scope);
  if (operation.action === "fee_tier") await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
  if ((operation.action === "contract" || operation.action === "reminder") && actor.role !== "super_admin")
    throw new ForbiddenError("Super admin access required");
  try {
    return c.json(await updateAdminCampSettings(orgId, actor.profileId, operation), 200);
  } catch (error) {
    return reject(error);
  }
});
