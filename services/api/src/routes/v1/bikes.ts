import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  assignBike,
  BikeConflictError,
  BikeNotFoundError,
  createBike,
  DuplicateBikeIdError,
  getBikeById,
  getMemberBikeStatus,
  getProfileById,
  listActiveBikeTypes,
  listAdminBikeInventory,
  listAdminBikeRentals,
  listBikes,
  registerBikeInterest,
  updateBike,
} from "@playa-os/db";
import { cancelMemberBikeRental } from "@playa-os/portal-data/bikes/cancel-rental";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";

import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember, resolveMemberTarget } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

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
    id: z.string().uuid(),
    bikeId: z.string(),
    typeId: z.string().uuid(),
    // `status` is text + CHECK (not a pg enum), so the DB type is `string`;
    // keeping it `z.string()` avoids a serializer type mismatch.
    status: z.string(),
    currentRenterId: z.string().uuid().nullable(),
    ownershipType: z.enum(["camp_owned", "member_stored"]).nullable(),
    ownerId: z.string().uuid().nullable(),
    notes: z.string().nullable(),
    orgId: z.string().uuid(),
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
    year: z.number().int().nullable(),
    eventId: z.string().uuid().nullable(),
    status: z.string(),
    depositAmount: z.string().nullable(),
    checkedOutAt: z.string().nullable(),
    createdAt: z.string().nullable(),
    bike: z.object({ id: z.string(), bikeId: z.string(), status: z.string() }).nullable(),
    bikeType: BikeTypeRefSchema,
  })
  .openapi("MemberBikeRental");

const AdminBikeInventorySchema = z
  .object({
    id: z.string().uuid(),
    bikeId: z.string(),
    typeId: z.string().uuid(),
    status: z.string(),
    currentRenterId: z.string().uuid().nullable(),
    notes: z.string().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
    ownershipType: z.enum(["camp_owned", "member_stored"]).nullable(),
    ownerId: z.string().uuid().nullable(),
    orgId: z.string().uuid(),
    bikeType: z.object({ name: z.string() }).nullable(),
    currentRenter: z.object({ name: z.string().nullable() }).nullable(),
  })
  .openapi("AdminBikeInventory");

const AdminBikeRentalSchema = z
  .object({
    id: z.string().uuid(),
    memberId: z.string().uuid(),
    bikeId: z.string().uuid().nullable(),
    typeId: z.string().uuid(),
    year: z.number().int(),
    status: z.string(),
    waiverSignedAt: z.string().nullable(),
    waiverDocumentId: z.string().uuid().nullable(),
    paymentTransactionId: z.string().nullable(),
    depositPaid: z.boolean().nullable(),
    depositAmount: z.string().nullable(),
    checkedOutAt: z.string().nullable(),
    checkedOutBy: z.string().uuid().nullable(),
    returnedAt: z.string().nullable(),
    returnedTo: z.string().uuid().nullable(),
    depositStatus: z.string().nullable(),
    damageNotes: z.string().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
    orgId: z.string().uuid(),
    member: z.object({ name: z.string().nullable(), email: z.string().nullable() }).nullable(),
    bikeType: z.object({ name: z.string() }).nullable(),
    bike: z.object({ bikeId: z.string() }).nullable(),
  })
  .openapi("AdminBikeRental");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("BikeError");

const errorResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  429: rateLimit429(ErrorSchema),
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

const adminBikeInventoryRoute = createRoute({
  method: "get",
  path: "/admin/bikes/inventory",
  tags: ["Bikes"],
  summary: "List camp-owned bike inventory for administrators",
  description: "Returns camp-owned inventory with bike type and current renter. Requires admin role and members:read.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.array(AdminBikeInventorySchema) } },
      description: "Bike inventory",
    },
    ...errorResponses,
  },
});

const adminBikeTypesRoute = createRoute({
  method: "get",
  path: "/admin/bikes/types",
  tags: ["Bikes"],
  summary: "List active bike types for administrators",
  description: "Returns active bike types ordered by name. Requires admin role and members:read.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.array(z.object({ id: z.string().uuid(), name: z.string() })) } },
      description: "Active bike types",
    },
    ...errorResponses,
  },
});

const adminBikeRentalsRoute = createRoute({
  method: "get",
  path: "/admin/bikes/rentals",
  tags: ["Bikes"],
  summary: "List active in-house bike rentals for administrators",
  description:
    "Returns non-terminal rentals for the requested camp year, newest first. Requires admin role and members:read.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ year: z.coerce.number().int().min(2000).max(2200) }) },
  responses: {
    200: { content: { "application/json": { schema: z.array(AdminBikeRentalSchema) } }, description: "Bike rentals" },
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
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Bike type not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "A bike with this bikeId exists" },
    ...errorResponses,
  },
});

const getBikeRoute = createRoute({
  method: "get",
  path: "/bikes/{id}",
  tags: ["Bikes"],
  summary: "Get a bike by ID",
  description:
    "Returns one fleet bike with its type and current renter. Uses the row UUID (`id` from list/create), not the human-readable `bikeId` label.",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Bike row UUID" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: BikeSchema } }, description: "Bike" },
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
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Bike id" }) }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            memberId: z.string().uuid().optional().openapi({
              description: "Member profile id (defaults to the acting member; required for admin callers)",
            }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ rentalId: z.string(), bike: BikeSchema }) } },
      description: "Bike assigned",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Admin caller omitted memberId" },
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
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            memberId: z.string().uuid().optional().openapi({
              description: "Member profile id (defaults to the acting member; required for admin callers)",
            }),
            typeId: z.string().uuid().openapi({ description: "Bike type id" }),
            year: z.coerce.number().int().optional().openapi({ description: "Camp year (defaults to current year)" }),
          }),
        },
      },
    },
  },
  responses: {
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Admin caller omitted memberId" },
    201: {
      content: { "application/json": { schema: z.object({ rentalId: z.string() }) } },
      description: "Interest registered",
    },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Member or bike type not found",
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
  description:
    "Returns the member's active (non-terminal) bike rentals with the assigned bike and type. Requires a member token; a non-admin member may omit memberId (or pass their own), an admin must name the member.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      memberId: z
        .string()
        .uuid()
        .optional()
        .openapi({ description: "Member profile id (defaults to the acting member; required for admin callers)" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(MemberRentalSchema) } },
      description: "Member rental status",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Admin caller omitted memberId" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Member not found" },
    ...errorResponses,
  },
});

const cancelRentalRoute = createRoute({
  method: "delete",
  path: "/members/bikes/{rentalId}",
  tags: ["Bikes"],
  summary: "Cancel the acting member's in-house bike rental",
  description:
    "Cancels a pending or reserved fleet rental owned by the acting member. Checked-out, returned, and already-cancelled rentals 404. Always the member token's own rental — there is no memberId to widen. Requires the members:write scope and a member token (PLA-1232, gap G10).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({
      rentalId: z.string().uuid().openapi({ description: "bike_rentals.id" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ cancelled: z.literal(true) }) } },
      description: "Cancelled",
    },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Rental not found, not owned, or not cancellable",
    },
    ...errorResponses,
  },
});

export const bikesRouter = new OpenAPIHono();

// Fleet CRUD stays org-level; assign / interest / status act on a member and are member-scoped.
bikesRouter.use("*", ...withApiKeyAndMember());

bikesRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { status, typeId } = c.req.valid("query");
  const rows = await listBikes(orgId, { status, typeId });
  return c.json(rows.map(serializeBike), 200);
});

bikesRouter.openapi(adminBikeInventoryRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireAdminMember(c);
  const rows = await listAdminBikeInventory(orgId);
  return c.json(
    rows.map(({ profile_currentRenterId, ...row }) => ({ ...row, currentRenter: profile_currentRenterId })),
    200,
  );
});

bikesRouter.openapi(adminBikeTypesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireAdminMember(c);
  return c.json(await listActiveBikeTypes(orgId), 200);
});

bikesRouter.openapi(adminBikeRentalsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireAdminMember(c);
  const { year } = c.req.valid("query");
  const rows = await listAdminBikeRentals(orgId, year);
  return c.json(
    rows.map(({ profile_memberId, bikeInventory, ...row }) => ({
      ...row,
      member: profile_memberId,
      bike: bikeInventory,
    })),
    200,
  );
});

bikesRouter.openapi(createBikeRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const body = c.req.valid("json");
  let id: string;
  try {
    ({ id } = await createBike({
      orgId,
      bikeId: body.bikeId,
      typeId: body.typeId,
      notes: body.notes ?? null,
      ownershipType: body.ownershipType,
    }));
  } catch (err) {
    if (err instanceof DuplicateBikeIdError) return c.json({ error: err.message, code: "CONFLICT" }, 409);
    if (err instanceof BikeNotFoundError) return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    throw err;
  }
  const bike = await getBikeById(id, orgId);
  // The row was just inserted; a miss here is an unexpected read failure, not a
  // client 404. Let it surface as a 500 via the error handler.
  if (!bike) throw new Error("Created bike could not be read back");
  return c.json(serializeBike(bike), 201);
});

bikesRouter.openapi(getBikeRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  const bike = await getBikeById(id, orgId);
  if (!bike) return c.json({ error: "Bike not found", code: "NOT_FOUND" }, 404);
  return c.json(serializeBike(bike), 200);
});

bikesRouter.openapi(updateBikeRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { id } = c.req.valid("param");
  const patch = c.req.valid("json");
  let updated: { id: string } | null;
  try {
    updated = await updateBike(id, orgId, patch);
  } catch (err) {
    if (err instanceof BikeNotFoundError) return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    throw err;
  }
  if (!updated) return c.json({ error: "Bike not found", code: "NOT_FOUND" }, 404);
  const bike = await getBikeById(id, orgId);
  if (!bike) return c.json({ error: "Bike not found", code: "NOT_FOUND" }, 404);
  return c.json(serializeBike(bike), 200);
});

bikesRouter.openapi(assignRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { id } = c.req.valid("param");
  // Member-scoped (PLA-1195): a member may only take a bike for themselves.
  const memberId = resolveMemberTarget(c, c.req.valid("json").memberId);
  // Validate the member belongs to this org before linking rentals /
  // currentRenterId to the profile (PLA-764).
  const member = await getProfileById(memberId, orgId);
  if (!member) return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
  try {
    const { rentalId } = await assignBike({ orgId, bikeId: id, memberId, year: await getActiveCampYear(orgId) });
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
  const { typeId, year } = c.req.valid("json");
  // Member-scoped (PLA-1195): a member may only register their own interest.
  const memberId = resolveMemberTarget(c, c.req.valid("json").memberId);
  // Validate the member belongs to this org before creating a rental that
  // FK-references the profile (PLA-764).
  const member = await getProfileById(memberId, orgId);
  if (!member) return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
  try {
    const { rentalId } = await registerBikeInterest({
      orgId,
      memberId,
      typeId,
      // Use the same org-scoped year as assignment and member workflows.
      year: year ?? (await getActiveCampYear(orgId)),
    });
    return c.json({ rentalId }, 201);
  } catch (err) {
    if (err instanceof BikeNotFoundError) return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    if (err instanceof BikeConflictError) return c.json({ error: err.message, code: "CONFLICT" }, 409);
    throw err;
  }
});

bikesRouter.openapi(statusRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  // Member-scoped (PLA-1195): a member may only read their own rental status,
  // and gets it by default; an admin has to say whose status they want.
  const memberId = resolveMemberTarget(c, c.req.valid("query").memberId);
  // Only expose rental status for members in the key's org (PLA-764).
  const member = await getProfileById(memberId, orgId);
  if (!member) return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
  const rows = await getMemberBikeStatus(orgId, memberId);
  return c.json(
    rows.map((r) => ({
      id: r.id,
      memberId: r.memberId,
      bikeId: r.bikeId,
      typeId: r.typeId,
      year: r.year,
      eventId: r.eventId,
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

bikesRouter.openapi(cancelRentalRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { profileId } = requireMember(c);
  const { rentalId } = c.req.valid("param");
  try {
    await cancelMemberBikeRental({ orgId, memberId: profileId, rentalId });
    return c.json({ cancelled: true as const }, 200);
  } catch (err) {
    if (err instanceof BikeNotFoundError) return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    throw err;
  }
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
