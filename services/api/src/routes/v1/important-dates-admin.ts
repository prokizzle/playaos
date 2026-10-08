import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { SettingsError } from "@playa-os/portal-data/settings/admin";
import {
  dateOperationSchema,
  listAdminImportantDates,
  updateAdminImportantDates,
} from "@playa-os/portal-data/settings/important-dates-admin";

import { ConflictError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const errors = { 400: rejected, 401: rejected, 403: rejected, 404: rejected, 409: rejected, 429: rateLimit429(error) };
const row = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  date: z.string(),
  endDate: z.string().nullable(),
  category: z.string().nullable(),
  notifyDaysBefore: z.array(z.number()).nullable(),
  isSystem: z.boolean().nullable(),
  slug: z.string().nullable(),
});
const get = createRoute({
  method: "get",
  path: "/admin/important-dates",
  tags: ["Important dates"],
  summary: "Read active-year dates including system and reminder metadata",
  security: [{ apiKey: [], memberToken: [] }],
  responses: { 200: { description: "Dates", content: { "application/json": { schema: z.array(row) } } }, ...errors },
});
const post = createRoute({
  method: "post",
  path: "/admin/important-dates",
  tags: ["Important dates"],
  summary: "Create, edit, or delete a custom camp date",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: dateOperationSchema } } } },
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
export const importantDatesAdminRouter = new OpenAPIHono();
importantDatesAdminRouter.use("*", ...withApiKeyAndMember());
importantDatesAdminRouter.openapi(get, async (c) => {
  const { orgId } = requireApiScope(c, "org:read");
  requireAdminMember(c);
  try {
    return c.json(await listAdminImportantDates(orgId), 200);
  } catch (error) {
    return reject(error);
  }
});
importantDatesAdminRouter.openapi(post, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    return c.json(await updateAdminImportantDates(orgId, c.req.valid("json")), 200);
  } catch (error) {
    return reject(error);
  }
});
