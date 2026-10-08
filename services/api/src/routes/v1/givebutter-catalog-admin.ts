import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { requireFinanceProfile } from "@playa-os/portal-data/payments/admin";
import { SettingsError } from "@playa-os/portal-data/settings/admin";
import {
  catalogOperationSchema,
  getAdminGivebutterCatalog,
  updateAdminGivebutterCatalog,
} from "@playa-os/portal-data/settings/givebutter-catalog-admin";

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
  security: [{ apiKey: [], memberToken: [] }],
  responses: { 200: { description: "Dates", content: { "application/json": { schema: row } } }, ...errors },
});
const post = createRoute({
  method: "post",
  path: "/admin/givebutter-catalog",
  tags: ["Givebutter catalog"],
  summary: "Sync the catalog or select the Base Dues provider item",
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
export const givebutterCatalogAdminRouter = new OpenAPIHono();
givebutterCatalogAdminRouter.use("*", ...withApiKeyAndMember());
givebutterCatalogAdminRouter.openapi(get, async (c) => {
  const { orgId } = requireApiScope(c, "dues:read");
  const actor = requireAdminMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
  try {
    return c.json(await getAdminGivebutterCatalog(orgId), 200);
  } catch (error) {
    return reject(error);
  }
});
givebutterCatalogAdminRouter.openapi(post, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  const actor = requireAdminMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, actor.profileId));
  try {
    return c.json(await updateAdminGivebutterCatalog(orgId, c.req.valid("json")), 200);
  } catch (error) {
    return reject(error);
  }
});
