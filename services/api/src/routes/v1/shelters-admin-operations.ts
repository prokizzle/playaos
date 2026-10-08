import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { applyAdminShelterOperation } from "@playa-os/portal-data/shelters/admin-operations";
import { OwnerShelterError } from "@playa-os/portal-data/shelters/owner";

import { ApiError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";
import { OwnerShelterCreateSchema, OwnerShelterPatchSchema } from "./shelter-self";

const id = z.string().uuid();
export const AdminShelterOperationSchema = z
  .discriminatedUnion("action", [
    z.object({ action: z.literal("approve"), assignmentId: id }).strict(),
    z.object({ action: z.literal("remove"), assignmentId: id }).strict(),
    z
      .object({
        action: z.literal("status"),
        assignmentId: id,
        status: z.enum(["pending", "confirmed", "invited", "declined"]),
      })
      .strict(),
    z
      .object({ action: z.literal("assign"), shelterId: id, userId: id, forceOverCapacity: z.boolean().optional() })
      .strict(),
    z
      .object({ action: z.literal("move"), shelterId: id, userId: id, forceOverCapacity: z.boolean().optional() })
      .strict(),
    z.object({ action: z.literal("transfer"), shelterId: id, newOwnerUserId: id }).strict(),
    z.object({ action: z.literal("create"), ownerUserId: id, data: OwnerShelterCreateSchema }).strict(),
    z.object({ action: z.literal("update"), shelterId: id, data: OwnerShelterPatchSchema }).strict(),
    z
      .object({
        action: z.literal("placement"),
        shelterId: id,
        mapX: z.number().int().nullable(),
        mapY: z.number().int().nullable(),
      })
      .strict(),
    z.object({ action: z.literal("delete"), shelterId: id }).strict(),
  ])
  .openapi("AdminShelterOperation");
const result = z
  .object({ success: z.literal(true), shelterId: id.optional(), feesRecalculated: z.boolean().optional() })
  .openapi("AdminShelterOperationResult");
const error = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "post",
  path: "/admin/shelters/operations",
  tags: ["Shelters"],
  security: [{ apiKey: [], memberToken: [] }],
  summary: "Manage shelter assignments, ownership, fees and placement as an administrator",
  request: { body: { required: true, content: { "application/json": { schema: AdminShelterOperationSchema } } } },
  responses: {
    200: { description: "Operation complete", content: { "application/json": { schema: result } } },
    400: { description: "Invalid operation", content: { "application/json": { schema: error } } },
    401: { description: "Unauthorized", content: { "application/json": { schema: error } } },
    403: { description: "Forbidden", content: { "application/json": { schema: error } } },
    404: { description: "Not found", content: { "application/json": { schema: error } } },
    409: { description: "Conflict", content: { "application/json": { schema: error } } },
    429: rateLimit429(error),
  },
});
export const sheltersAdminOperationsRouter = new OpenAPIHono();
sheltersAdminOperationsRouter.use("*", ...withApiKeyAndMember());
sheltersAdminOperationsRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    return c.json(await applyAdminShelterOperation(orgId, c.req.valid("json")), 200);
  } catch (error) {
    if (error instanceof OwnerShelterError) {
      const statuses = { validation: 400, forbidden: 403, not_found: 404, conflict: 409 };
      const codes = {
        validation: "VALIDATION",
        forbidden: "FORBIDDEN",
        not_found: "NOT_FOUND",
        conflict: "CONFLICT",
      } as const;
      throw new ApiError(error.message, codes[error.code], statuses[error.code]);
    }
    throw error;
  }
});
