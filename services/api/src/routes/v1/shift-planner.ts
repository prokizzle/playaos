import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { ShiftAdminOperationError } from "@playa-os/portal-data/shifts/admin-operations";
import { getShiftPlannerData } from "@playa-os/portal-data/shifts/planner";

import { ConflictError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const Shelter = z.object({ id: z.string(), name: z.string(), shelterType: z.string() });
const Response = z
  .object({
    year: z.number(),
    shelters: z.array(Shelter),
    members: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        email: z.string().nullable(),
        dietaryRestrictions: z.array(z.string()).nullable(),
        shiftCapabilities: z.array(z.string()).nullable(),
        arrivalDate: z.string().nullable(),
        departureDate: z.string().nullable(),
        shelters: z.array(Shelter),
      }),
    ),
  })
  .openapi("ShiftPlannerData");
const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errorResponse = { description: "Request rejected", content: { "application/json": { schema: ErrorSchema } } };
const route = createRoute({
  method: "get",
  path: "/admin/shifts/planner",
  tags: ["Shifts"],
  summary: "Read member travel and shelter eligibility for shift planning",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() }) },
  responses: {
    200: { description: "Planner membership snapshot", content: { "application/json": { schema: Response } } },
    401: errorResponse,
    403: errorResponse,
    409: errorResponse,
    429: rateLimit429(ErrorSchema),
  },
});
export const shiftPlannerRouter = new OpenAPIHono();
shiftPlannerRouter.use("*", ...withApiKeyAndMember());
shiftPlannerRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:read");
  requireApiScope(c, "members:read");
  requireAdminMember(c);
  try {
    return c.json(await getShiftPlannerData(orgId, c.req.valid("query").year), 200);
  } catch (error) {
    if (error instanceof ShiftAdminOperationError) throw new ConflictError(error.message);
    throw error;
  }
});
