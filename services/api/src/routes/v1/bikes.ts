import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  assignBike,
  BikeConflictError,
  BikeNotFoundError,
  createBike,
  getBikeById,
  getMemberBikeStatus,
  listBikes,
  registerBikeInterest,
  updateBike,
} from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

// NOTE: there are no dedicated `bikes:read` / `bikes:write` scopes in
// API_KEY_SCOPES, so the bike fleet endpoints reuse `members:read` /
// `members:write` (bikes are member-facing resources). If bike-specific
// scopes are added later, swap the requireApiScope() calls here.

const BIKE_STATUS_VALUES = ["available", "rented", "maintenance", "retired"] as const;
const bikeStatusSchema = z.enum(BIKE_STATUS_VALUES);

const BikeTypeRefSchema = z.object({ id: z.string(), name: z.string() }).nullable();
const RenterRefSchema = z.object({ id: z.string(), name: z.string().nullable() }).nullable();

const BikeSchema = z
  .object({
    id: z.string(),
    bikeId: z.string(),
    typeId: z.string(),
    status: z.string(),
    currentRenterId: z.string().nullable(),
    ownershipType: z.string().nullable(),
    ownerId: z.string().nullable(),
    notes: z.string().nullable(),
    orgId: z.string(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
    bikeType: BikeTypeRefSchema,
    currentRenter: RenterRefSchema,
  })
  .openapi("Bike");

const MemberRentalSchema = z
  .object({
    id: z.string(),
    memberId: z.string(),
    bikeId: z.string().nullable(),
    typeId: z.string(),
    year: z.number().int(),
    status: z.string(),
    depositAmount: z.string().nullable(),
    checkedOutAt: z.string().nullable(),
    createdAt: z.string().nullable(),
    bike: z.object({ id: z.string(), bikeId: z.string(), status: z.string() }).nullable(),
    bikeType: BikeTypeRefSchema,
  })
  .openapi("MemberBikeRental");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("BikeError");

const errorResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  429: {
    content: { "application/json": { schema: ErrorSchema } },
    description:
      "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
  },
} as const;

const listRoute = createRoute({
  method: "get",
  path: "/bikes",
  tags: ["Bikes"],
  summary: "List the bike fleet",
  description: "Returns bikes with their type and current renter. Filter by status and/or type.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      status: bikeStatusSchema.optional().openapi({ description: "Filter by inventory status" }),
      typeId: z.string().uuid().optional().openapi({ description: "Filter by bike type id" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(BikeSchema) } }, description: "List of bikes" },
    ...errorResponses,
  },
});

const createBikeRoute = createRoute({
  method: "post",
  path: "/bikes",
  tags: ["Bikes"],
  summary: "Add a bike to the fleet",
  security: [{ apiKey: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            bikeId: z.string().trim().min(1).openapi({ description: "Human-readable bike identifier" }),
            typeId: z.string().uuid().openapi({ description: "Bike type id" }),
            notes: z.string().trim().nullish(),
            ownershipType: z.enum(["camp_owned", "member_stored"]).optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: BikeSchema } }, description: "Created bike" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Bike not found" },
    ...errorResponses,
  },
});

const updateBikeRoute = createRoute({
  method: "patch",
  path: "/bikes/{id}",
  tags: ["Bikes"],
  summary: "Update a bike",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Bike id" }) }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            status: bikeStatusSchema.optional(),
            notes: z.string().trim().nullish(),
            typeId: z.string().uuid().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: BikeSchema } }, description: "Updated bike" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Bike not found" },
    ...errorResponses,
  },
});

const assignRoute = createRoute({
  method: "post",
  path: "/bikes/{id}/assign",
  tags: ["Bikes"],
  summary: "Assign a bike to a member",
  description:
    "Marks the bike as rented and assigns it to a member. Advances the member's reserved rental of this type to checked_out, or creates a checked_out rental. Returns 409 if the bike is not available.",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Bike id" }) }),
    body: {
      content: {
        "application/json": {
          schema: z.object({ memberId: z.string().uuid().openapi({ description: "Member profile id" }) }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ rentalId: z.string(), bike: BikeSchema }) } },
      description: "Bike assigned",
    },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Bike not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Bike not available" },
    ...errorResponses,
  },
});

const interestRoute = createRoute({
  method: "post",
  path: "/members/bikes/interest",
  tags: ["Bikes"],
  summary: "Register a member's bike interest",
  description:
    "Creates a pending bike rental (queue entry) for the member and bike type. Returns 409 if the member already has an active rental.",
  security: [{ apiKey: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            memberId: z.string().uuid().openapi({ description: "Member profile id" }),
            typeId: z.string().uuid().openapi({ description: "Bike type id" }),
            year: z.coerce.number().int().optional().openapi({ description: "Camp year (defaults to current year)" }),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: { "application/json": { schema: z.object({ rentalId: z.string() }) } },
      description: "Interest registered",
    },
    409: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Member already has an active rental",
    },
    ...errorResponses,
  },
});

const statusRoute = createRoute({
  method: "get",
  path: "/members/bikes/status",
  tags: ["Bikes"],
  summary: "Get a member's current bike/rental status",
  description: "Returns the member's active (non-terminal) bike rentals with the assigned bike and type.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({ memberId: z.string().uuid().openapi({ description: "Member profile id" }) }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(MemberRentalSchema) } },
      description: "Member rental status",
    },
    ...errorResponses,
  },
});

export const bikesRouter = new OpenAPIHono();

bikesRouter.use("*", ...withApiKey());

bikesRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { status, typeId } = c.req.valid("query");
  const rows = await listBikes(orgId, { status, typeId });
  return c.json(rows.map(serializeBike), 200);
});

bikesRouter.openapi(createBikeRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const body = c.req.valid("json");
  const { id } = await createBike({
    orgId,
    bikeId: body.bikeId,
    typeId: body.typeId,
    notes: body.notes ?? null,
    ownershipType: body.ownershipType,
  });
  const bike = await getBikeById(id, orgId);
  if (!bike) return c.json({ error: "Bike not found", code: "NOT_FOUND" }, 404);
  return c.json(serializeBike(bike), 201);
});

bikesRouter.openapi(updateBikeRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { id } = c.req.valid("param");
  const patch = c.req.valid("json");
  const updated = await updateBike(id, orgId, patch);
  if (!updated) return c.json({ error: "Bike not found", code: "NOT_FOUND" }, 404);
  const bike = await getBikeById(id, orgId);
  if (!bike) return c.json({ error: "Bike not found", code: "NOT_FOUND" }, 404);
  return c.json(serializeBike(bike), 200);
});

bikesRouter.openapi(assignRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { id } = c.req.valid("param");
  const { memberId } = c.req.valid("json");
  try {
    const { rentalId } = await assignBike({ orgId, bikeId: id, memberId });
    const bike = await getBikeById(id, orgId);
    if (!bike) return c.json({ error: "Bike not found", code: "NOT_FOUND" }, 404);
    return c.json({ rentalId, bike: serializeBike(bike) }, 200);
  } catch (err) {
    if (err instanceof BikeNotFoundError) return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    if (err instanceof BikeConflictError) return c.json({ error: err.message, code: "CONFLICT" }, 409);
    throw err;
  }
});

bikesRouter.openapi(interestRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { memberId, typeId, year } = c.req.valid("json");
  try {
    const { rentalId } = await registerBikeInterest({
      orgId,
      memberId,
      typeId,
      year: year ?? new Date().getUTCFullYear(),
    });
    return c.json({ rentalId }, 201);
  } catch (err) {
    if (err instanceof BikeConflictError) return c.json({ error: err.message, code: "CONFLICT" }, 409);
    throw err;
  }
});

bikesRouter.openapi(statusRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { memberId } = c.req.valid("query");
  const rows = await getMemberBikeStatus(orgId, memberId);
  return c.json(
    rows.map((r) => ({
      id: r.id,
      memberId: r.memberId,
      bikeId: r.bikeId,
      typeId: r.typeId,
      year: r.year,
      status: r.status,
      depositAmount: r.depositAmount,
      checkedOutAt: r.checkedOutAt,
      createdAt: r.createdAt,
      bike: r.bikeInventory ?? null,
      bikeType: r.bikeType ?? null,
    })),
    200,
  );
});

type BikeRow = Awaited<ReturnType<typeof listBikes>>[number];

function serializeBike(b: BikeRow) {
  return {
    id: b.id,
    bikeId: b.bikeId,
    typeId: b.typeId,
    status: b.status,
    currentRenterId: b.currentRenterId,
    ownershipType: b.ownershipType,
    ownerId: b.ownerId,
    notes: b.notes,
    orgId: b.orgId,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    bikeType: b.bikeType ?? null,
    currentRenter: b.profile_currentRenterId ?? null,
  };
}
