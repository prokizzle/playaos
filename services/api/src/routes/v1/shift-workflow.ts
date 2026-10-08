import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { ShiftAdminOperationError } from "@playa-os/portal-data/shifts/admin-operations";
import { runShiftAdminWorkflow } from "@playa-os/portal-data/shifts/admin-workflow";

import { ApiError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const id = z.string().uuid();
const Body = z
  .discriminatedUnion("action", [
    z
      .object({ action: z.literal("assign_member"), shiftId: id, memberId: id, forceAssign: z.boolean().optional() })
      .strict(),
    z
      .object({ action: z.literal("assign_shelter"), shiftId: id, shelterId: id, forceAssign: z.boolean().optional() })
      .strict(),
    z.object({ action: z.literal("publish") }).strict(),
  ])
  .openapi("ShiftAdminWorkflow");
const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errorResponse = { description: "Operation rejected", content: { "application/json": { schema: ErrorSchema } } };
const route = createRoute({
  method: "post",
  path: "/admin/shifts/workflow",
  tags: ["Shifts"],
  summary: "Assign members or publish shift notifications",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: Body } } } },
  responses: {
    200: {
      description: "Applied",
      content: {
        "application/json": {
          schema: z.object({
            assignedCount: z.number().optional(),
            skippedCount: z.number().optional(),
            notificationsSent: z.number().optional(),
            notificationsFailed: z.number().optional(),
            totalMembers: z.number().optional(),
          }),
        },
      },
    },
    400: errorResponse,
    401: errorResponse,
    403: errorResponse,
    404: errorResponse,
    409: errorResponse,
    429: rateLimit429(ErrorSchema),
  },
});
export const shiftWorkflowRouter = new OpenAPIHono();
shiftWorkflowRouter.use("*", ...withApiKeyAndMember());
shiftWorkflowRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const actor = requireAdminMember(c);
  try {
    return c.json(await runShiftAdminWorkflow(orgId, actor.profileId, c.req.valid("json")), 200);
  } catch (error) {
    if (error instanceof ShiftAdminOperationError)
      throw new ApiError(
        error.message,
        error.code === "not_found" ? "NOT_FOUND" : error.code === "conflict" ? "CONFLICT" : "VALIDATION",
        error.code === "not_found" ? 404 : error.code === "conflict" ? 409 : 400,
      );
    throw error;
  }
});
