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
import { loadBikeWaiverStatus } from "@playa-os/portal-data/bikes/waiver-scope";
import { assignEventBike, NOT_TAKING_PART, reserveEventBike } from "@playa-os/portal-data/bikes/writers";
import { AdminBikeError } from "@playa-os/portal-data/members/admin-bike-error";
import { bikeRentalScopeCondition } from "@playa-os/portal-data/members/bike-rental-scope";
import {
  ConflictError as PortalConflictError,
  NotFoundError as PortalNotFoundError,
  ValidationError as PortalValidationError,
} from "@playa-os/portal-infra/errors";
import type { Context } from "hono";

import {
  EventReadOnlyErrorSchema,
  eventRequired409,
  eventRequiredOrConflict409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveCallerYearedEventScope,
  resolveRequiredYearedEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, requireMember, resolveMemberTarget } from "../../middleware/member-auth";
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
    eventId: z.string().uuid().nullable(),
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
    "Returns non-terminal rentals for one event (`eventId`) or camp year (`year`), newest first. One is required. An event includes event-less rentals of the camp year it was migrated from; a year that matches several events fails with EVENT_REQUIRED. Requires admin role and members:read.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery).strict() },
  responses: {
    200: { content: { "application/json": { schema: z.array(AdminBikeRentalSchema) } }, description: "Bike rentals" },
    400: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "No scope, or year and eventId disagree",
    },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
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
  // Admin-only (playa-0i3qp.11.65). Route middleware runs before the body validator, so a non-admin
  // is 403 even when the body is invalid, never 400 for a missing memberId.
  middleware: [
    async (c, next) => {
      requireApiScope(c, "members:write");
      requireAdminMember(c);
      await next();
    },
  ] as const,
  tags: ["Bikes"],
  summary: "Assign a bike to a member",
  description:
    "Admin-only: marks the bike as rented and assigns it to the named member, for one event (`eventId`) or camp year (`year`); with neither, the configured active camp year. A non-admin member is 403 FORBIDDEN on both paths and takes a bike with POST /members/me/bikes instead. On the annual path it advances the member's reserved rental of this type to checked_out, or creates a checked_out rental. In an event it does the same on the event: it advances the member's reserved rental of this type in the event, or creates a checked_out rental on the event, which needs the member's confirmed, attending participation (400 NOT_TAKING_PART). Neither path checks the waiver or the deposit, and both record the admin who assigned it. Returns 409 BIKE_NOT_AVAILABLE if the bike is not available, 409 ACTIVE_RENTAL_EXISTS when the member already has another active rental in the event, or 409 EVENT_REQUIRED when a year matches several events.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Bike id" }) }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            memberId: z.string().uuid().openapi({ description: "Member profile id to assign the bike to" }),
            ...eventScopeBody,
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
    400: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "memberId missing or invalid, invalid scope, the member does not take part in the event (NOT_TAKING_PART), or the event has no dates or timezone (EVENT_WINDOW_REQUIRED)",
    },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Bike, member or event not found" },
    409: eventRequiredOrConflict409(
      ErrorSchema,
      "Bike not available (BIKE_NOT_AVAILABLE), or the member has another active rental (ACTIVE_RENTAL_EXISTS)",
    ),
    ...errorResponses,
    403: {
      content: { "application/json": { schema: z.union([EventReadOnlyErrorSchema, ErrorSchema]) } },
      description:
        "Insufficient scope; the caller is not an admin (FORBIDDEN); or the event is archived and read-only (EVENT_READ_ONLY)",
    },
  },
});

const interestRoute = createRoute({
  method: "post",
  path: "/members/bikes/interest",
  tags: ["Bikes"],
  summary: "Register a member's bike interest",
  description:
    "Creates a pending bike rental (queue entry) for the member and bike type, for one event (`eventId`) or camp year (`year`); with neither, the configured active camp year. An event rental needs the member's confirmed, attending participation and takes the event's bike waiver into account; an archived event is refused with EVENT_READ_ONLY. Returns 409 if the member already has an active rental in the scope, or when a year matches several events (EVENT_REQUIRED).",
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
            ...eventScopeBody,
          }),
        },
      },
    },
  },
  responses: {
    400: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Admin caller omitted memberId, invalid scope, or the member is not taking part in the event",
    },
    201: {
      content: { "application/json": { schema: z.object({ rentalId: z.string() }) } },
      description: "Interest registered",
    },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Member or bike type not found",
    },
    409: eventRequiredOrConflict409(ErrorSchema, "Member already has an active rental"),
    ...errorResponses,
    403: {
      content: { "application/json": { schema: z.union([EventReadOnlyErrorSchema, ErrorSchema]) } },
      description: "Insufficient scope; or the event is archived and read-only (EVENT_READ_ONLY)",
    },
  },
});

const statusRoute = createRoute({
  method: "get",
  path: "/members/bikes/status",
  tags: ["Bikes"],
  summary: "Get a member's current bike/rental status",
  description:
    "Returns the member's active (non-terminal) bike rentals with the assigned bike and type. Requires a member token; a non-admin member may omit memberId (or pass their own), an admin must name the member. Draft events are admin-only (ADR-128): for anyone but an active admin, rentals under a draft event are left out.",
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

// Fleet CRUD stays org-level; interest and status act on a member and are member-scoped. Assign is
// admin-only (playa-0i3qp.11.65).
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

bikesRouter.openapi(
  adminBikeRentalsRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    const scope = await resolveRequiredYearedEventScope(orgId, c.req.valid("query"));
    const rows = await listAdminBikeRentals(orgId, bikeRentalScopeCondition(orgId, scope), scope.year);
    return c.json(
      rows.map(({ profile_memberId, bikeInventory, ...row }) => ({
        ...row,
        member: profile_memberId,
        bike: bikeInventory,
      })),
      200,
    );
  },
  rejectInvalidScopeParams,
);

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

bikesRouter.openapi(
  assignRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const { id } = c.req.valid("param");
    const { memberId: requestedMemberId, ...params } = c.req.valid("json");
    // Admin-only on both paths (playa-0i3qp.11.65): an assign skips the waiver and the deposit, so a
    // member takes a bike through a reservation and an admin checkout. The route middleware has
    // already refused a non-admin; this reads the acting admin.
    const actor = requireAdminMember(c);
    const memberId = resolveMemberTarget(c, requestedMemberId);
    // Validate the member belongs to this org before linking rentals /
    // currentRenterId to the profile (PLA-764).
    const member = await getProfileById(memberId, orgId);
    if (!member) return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
    const scope = await resolveYearedEventScope(orgId, params, { access: "write" });
    try {
      const { rentalId } =
        scope.kind === "event"
          ? await assignEventBike(orgId, {
              actorId: actor.profileId,
              memberId,
              bikeInventoryId: id,
              scope: { kind: "event", event: scope.event, year: scope.year },
            })
          : await assignBike({ orgId, bikeId: id, memberId, year: scope.year, assignedByProfileId: actor.profileId });
      const bike = await getBikeById(id, orgId);
      if (!bike) return c.json({ error: "Bike not found", code: "NOT_FOUND" }, 404);
      return c.json({ rentalId, bike: serializeBike(bike) }, 200);
    } catch (err) {
      return bikeWriteError(c, err);
    }
  },
  rejectInvalidScopeParams,
);

bikesRouter.openapi(
  interestRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const { typeId, memberId: requestedMemberId, ...params } = c.req.valid("json");
    // Member-scoped (PLA-1195): a member may only register their own interest.
    const memberId = resolveMemberTarget(c, requestedMemberId);
    // Validate the member belongs to this org before creating a rental that
    // FK-references the profile (PLA-764).
    const member = await getProfileById(memberId, orgId);
    if (!member) return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
    // A draft event is visible to an active admin only (ADR-128).
    const scope = await resolveCallerYearedEventScope(orgId, params, isActiveAdminMember(requireMember(c)), {
      access: "write",
    });
    try {
      if (scope.kind === "annual") {
        const { rentalId } = await registerBikeInterest({ orgId, memberId, typeId, year: scope.year });
        return c.json({ rentalId }, 201);
      }
      // The portal's event writer: participation and the archived-event check run in its transaction.
      const event = { kind: "event" as const, event: scope.event, year: scope.year };
      const waiver = await loadBikeWaiverStatus(orgId, memberId, event);
      const { id: rentalId } = await reserveEventBike(orgId, event, memberId, typeId, waiver);
      return c.json({ rentalId }, 201);
    } catch (err) {
      return bikeWriteError(c, err);
    }
  },
  rejectInvalidScopeParams,
);

bikesRouter.openapi(statusRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  // Member-scoped (PLA-1195): a member may only read their own rental status,
  // and gets it by default; an admin has to say whose status they want.
  const memberId = resolveMemberTarget(c, c.req.valid("query").memberId);
  // Only expose rental status for members in the key's org (PLA-764).
  const member = await getProfileById(memberId, orgId);
  if (!member) return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
  // Drafts are admin-only (ADR-128): this all-years read leaves rentals under a draft event out.
  const rows = await getMemberBikeStatus(orgId, memberId, {
    hideDraftEvents: !isActiveAdminMember(requireMember(c)),
  });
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
  const member = requireMember(c);
  const { rentalId } = c.req.valid("param");
  try {
    await cancelMemberBikeRental({
      orgId,
      memberId: member.profileId,
      rentalId,
      hideDrafts: !isActiveAdminMember(member),
    });
    return c.json({ cancelled: true as const }, 200);
  } catch (err) {
    if (err instanceof BikeNotFoundError) return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    throw err;
  }
});

/** The JSON error for a bike write's domain error (annual `@playa-os/db` or event `@playa-os/portal-data`); rethrows the rest. */
function bikeWriteError(c: Context, err: unknown) {
  if (err instanceof BikeNotFoundError || err instanceof PortalNotFoundError) {
    return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
  }
  if (err instanceof BikeConflictError || err instanceof PortalConflictError) {
    return c.json({ error: err.message, code: "CONFLICT" }, 409);
  }
  if (err instanceof PortalValidationError) {
    const code = err.message === NOT_TAKING_PART ? "NOT_TAKING_PART" : "VALIDATION";
    return c.json({ error: err.message, code }, 400);
  }
  if (err instanceof AdminBikeError) {
    if (err.code === "not_found") return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    if (err.code === "conflict") return c.json({ error: err.message, code: err.reason ?? "CONFLICT" }, 409);
    return c.json({ error: err.message, code: err.reason ?? "VALIDATION" }, 400);
  }
  throw err;
}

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
