import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { SettingsError } from "@playa-os/portal-data/settings/admin";
import { bookkeepingOperationSchema, runBookkeepingOperation } from "@playa-os/portal-data/settings/bookkeeping-admin";

import { ConflictError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const route = createRoute({
  method: "post",
  path: "/admin/bookkeeping/operations",
  tags: ["Bookkeeping"],
  summary: "Close a camp year, start the next planning year, or save lessons",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: bookkeepingOperationSchema } } } },
  responses: {
    200: { description: "Saved", content: { "application/json": { schema: z.object({ success: z.literal(true) }) } } },
    400: rejected,
    401: rejected,
    403: rejected,
    404: rejected,
    409: rejected,
    429: rateLimit429(error),
  },
});
export const bookkeepingAdminRouter = new OpenAPIHono();
bookkeepingAdminRouter.use("*", ...withApiKeyAndMember());
bookkeepingAdminRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  requireAdminMember(c);
  try {
    return c.json(await runBookkeepingOperation(orgId, c.req.valid("json")), 200);
  } catch (error) {
    if (error instanceof SettingsError) {
      if (error.code === "not_found") throw new NotFoundError(error.message);
      throw new ConflictError(error.message);
    }
    throw error;
  }
});
