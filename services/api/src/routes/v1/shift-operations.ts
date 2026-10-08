import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { runShiftAdminOperation, ShiftAdminOperationError } from "@playa-os/portal-data/shifts/admin-operations";

import { ApiError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const SIGNUP_ROLES = [
  "lead",
  "grill_master",
  "batter_maker",
  "fluffer",
  "volunteer",
  "water",
  "pump_trucks",
  "placement",
  "power_hookup",
  "burn_barrel",
  "compost_recycling",
] as const;
const id = z.string().uuid();
const date = z.string().date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/);
const typeFields = {
  name: z.string().trim().min(1),
  description: z.string().optional(),
  durationHours: z.number().positive(),
};
const shiftFields = { shiftTypeId: id, startTime: time, endTime: time, maxSlots: z.number().int().positive() };
const Body = z
  .discriminatedUnion("action", [
    z.object({ action: z.literal("create_type"), ...typeFields }).strict(),
    z
      .object({
        action: z.literal("update_type"),
        id,
        name: typeFields.name.optional(),
        description: typeFields.description,
        durationHours: typeFields.durationHours.optional(),
      })
      .strict(),
    z.object({ action: z.literal("delete_type"), id }).strict(),
    z
      .object({ action: z.literal("create_shift"), ...shiftFields, shiftDate: date, notes: z.string().optional() })
      .strict(),
    z.object({ action: z.literal("bulk_create"), ...shiftFields, dates: z.array(date).min(1).max(500) }).strict(),
    z
      .object({
        action: z.literal("update_shift"),
        id,
        startTime: time.optional(),
        endTime: time.optional(),
        maxSlots: shiftFields.maxSlots.optional(),
        notes: z.string().optional(),
      })
      .strict(),
    z.object({ action: z.literal("delete_shift"), id }).strict(),
    z.object({ action: z.literal("clear_day"), date }).strict(),
    z.object({ action: z.literal("copy_day"), sourceDate: date, targetDate: date }).strict(),
    z.object({ action: z.literal("remove_signup"), id }).strict(),
    z.object({ action: z.literal("signup_role"), id, role: z.enum(SIGNUP_ROLES) }).strict(),
  ])
  .refine((value) => !["update_type", "update_shift"].includes(value.action) || Object.keys(value).length > 2, {
    message: "No fields to update",
  })
  .openapi("ShiftAdminOperation");
const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errorResponse = { description: "Operation rejected", content: { "application/json": { schema: ErrorSchema } } };
const route = createRoute({
  method: "post",
  path: "/admin/shifts/operations",
  tags: ["Shifts"],
  summary: "Update the camp shift planner",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: Body } } } },
  responses: {
    200: {
      description: "Applied atomically",
      content: {
        "application/json": {
          schema: z.object({
            id: z.string().optional(),
            createdCount: z.number().optional(),
            deletedCount: z.number().optional(),
            copiedCount: z.number().optional(),
            skippedCount: z.number().optional(),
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
export const shiftOperationsRouter = new OpenAPIHono();
shiftOperationsRouter.use("*", ...withApiKeyAndMember());
shiftOperationsRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  requireAdminMember(c);
  try {
    return c.json(await runShiftAdminOperation(orgId, c.req.valid("json")), 200);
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
