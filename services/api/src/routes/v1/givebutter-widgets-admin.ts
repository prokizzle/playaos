import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { requireFinanceProfile } from "@playa-os/portal-data/payments/admin";
import { SettingsError } from "@playa-os/portal-data/settings/admin";
import {
  getAdminWidgets,
  updateAdminWidget,
  widgetOperationSchema,
} from "@playa-os/portal-data/settings/givebutter-widgets-admin";

import { ConflictError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { paymentOperation } from "./payments-admin";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const errors = { 400: rejected, 401: rejected, 403: rejected, 404: rejected, 409: rejected, 429: rateLimit429(error) };
const row = z.object({
  year: z.number(),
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
  summary: "Read active-year payment widget configuration",
  security: [{ apiKey: [], memberToken: [] }],
  responses: { 200: { description: "Dates", content: { "application/json": { schema: row } } }, ...errors },
});
const post = createRoute({
  method: "post",
  path: "/admin/givebutter-widgets",
  tags: ["Givebutter widgets"],
  summary: "Create, delete, or toggle a payment widget",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: widgetOperationSchema } } } },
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
export const givebutterWidgetsAdminRouter = new OpenAPIHono();
givebutterWidgetsAdminRouter.use("*", ...withApiKeyAndMember());
givebutterWidgetsAdminRouter.openapi(get, async (c) => {
  const { orgId } = requireApiScope(c, "dues:read");
  const actor = requireAdminMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
  try {
    return c.json(await getAdminWidgets(orgId), 200);
  } catch (error) {
    return reject(error);
  }
});
givebutterWidgetsAdminRouter.openapi(post, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  const actor = requireAdminMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
  try {
    return c.json(await updateAdminWidget(orgId, c.req.valid("json")), 200);
  } catch (error) {
    return reject(error);
  }
});
