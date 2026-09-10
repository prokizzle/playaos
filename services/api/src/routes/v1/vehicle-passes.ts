import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getVehiclePassById, listVehiclePasses } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, requireMember, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const VEHICLE_PASS_STATUSES = ["need_pass", "have_pass"] as const;

const VehiclePassSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    year: z.number().int(),
    vehiclePassStatus: z.enum(VEHICLE_PASS_STATUSES).nullable(),
  })
  .openapi("VehiclePass");

const VehiclePassListResponseSchema = paginatedResponse(VehiclePassSchema, "VehiclePassListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("VehiclePassError");

const vehiclePassIdParam = z.object({
  id: z.string().uuid().openapi({ description: "Vehicle-pass row ID (member_camp_years uuid)" }),
});

const listRoute = createRoute({
  method: "get",
  path: "/vehicle-passes",
  tags: ["Vehicle Passes"],
  summary: "List member vehicle pass statuses",
  description:
    "Returns vehicle-pass tracking rows per member/year. Requires the vehicle-passes:read scope. Requires a member token; a non-admin member sees only their own rows, an admin may filter by any member or none.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      vehiclePassStatus: z.enum(VEHICLE_PASS_STATUSES).optional().openapi({ description: "Filter by status" }),
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: VehiclePassListResponseSchema } },
      description: "List of vehicle-pass rows",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/vehicle-passes/{id}",
  tags: ["Vehicle Passes"],
  summary: "Get a vehicle pass row",
  description: "Requires the vehicle-passes:read scope.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: vehiclePassIdParam },
  responses: {
    200: { content: { "application/json": { schema: VehiclePassSchema } }, description: "Vehicle-pass row" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Vehicle-pass row not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const vehiclePassesRouter = new OpenAPIHono();

vehiclePassesRouter.use("*", ...withApiKeyAndMember());

function serializeVehiclePass(row: NonNullable<Awaited<ReturnType<typeof getVehiclePassById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    userId: row.userId,
    year: row.year,
    vehiclePassStatus: row.vehiclePassStatus,
  };
}

vehiclePassesRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "vehicle-passes:read");
  const { year, vehiclePassStatus, userId, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own rows.
  const rows = await listVehiclePasses(orgId, {
    year,
    vehiclePassStatus,
    userId: scopeToMember(c, userId),
    limit: limit + 1,
    offset,
  });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data.map(serializeVehiclePass), nextCursor: page.nextCursor }, 200);
});

vehiclePassesRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "vehicle-passes:read");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  const pass = await getVehiclePassById(id, orgId);
  if (!pass || !canAccessMemberRow(member, pass.userId)) throw new NotFoundError("Vehicle pass", id);
  return c.json(serializeVehiclePass(pass), 200);
});
