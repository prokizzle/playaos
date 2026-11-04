import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { requireDustjunkieConfig } from "@playa-os/portal-data/dustjunkie/config";
import { DustjunkieError, DustjunkieNotEnabledError } from "@playa-os/portal-data/dustjunkie/errors";
import { myBikeReservationSchema } from "@playa-os/portal-data/dustjunkie/reservation";
import {
  type BikeInterestScope,
  type BikeRentalReservationScope,
  getBikeRentalCatalog,
  listBikeRentalReservations,
  listInterestedNotReserved,
  submitMemberBikeRentalRequest,
} from "@playa-os/portal-data/dustjunkie/service";
import {
  DUSTJUNKIE_WAIVER_CHECKBOXES,
  DUSTJUNKIE_WAIVER_TEXT,
  dustjunkieWaiverVersion,
} from "@playa-os/portal-data/dustjunkie/waiver";
import {
  ConflictError as PortalConflictError,
  NotFoundError as PortalNotFoundError,
  ValidationError as PortalValidationError,
} from "@playa-os/portal-infra/errors";
import type { Context } from "hono";

import { ApiError, ConflictError, ForbiddenError, ValidationError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  requireConfiguredCampYear,
  resolveRequestEventScope,
} from "../../lib/event-scope";
import { captureException } from "../../lib/sentry";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

/**
 * DustJunkie bike rentals (PLA-1180).
 *
 * DustJunkie is an outside rental company that owns the inventory, the
 * reservations and the request workflow. These routes are thin adapters over
 * `@playa-os/portal-data/dustjunkie/service` (ADR-054). This namespace is
 * separate from `/bikes`, which is the camp's own fleet.
 *
 * Every route needs the camp's active DustJunkie config, read from the API
 * key's org alone. Without one it is a 403.
 *
 * Scoping (ADR-086):
 * - catalog, waiver, interested-not-reserved: org-level, like any camp-wide surface.
 * - requests: the acting member only. There is no `memberId`: nobody can accept
 *   a waiver or give billing details on someone else's behalf.
 * - reservations: `scopeToMember`, the same rule as `GET /dues`. Admin and
 *   super_admin may list the whole camp or name a member; everyone else gets
 *   their own rows. Admin sub-roles grant nothing extra.
 *
 * No bike-specific scopes exist, so these reuse `members:read` / `members:write`,
 * as `/bikes` and `/packing` do.
 */

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("BikeRentalError");

const deliverySchema = z.enum(["individual_pickup", "camp_delivery"]);

const CatalogItemSchema = z
  .object({
    model: z
      .string()
      .openapi({ description: "Customer-facing option label. Send it back as `model` when requesting a bike." }),
    bikeType: z.string().openapi({ description: "DustJunkie bike_type behind the option" }),
    framePreference: z.enum(["standard", "step-through"]),
    price: z.number().openapi({ description: "Per-rental price" }),
    deposit: z.number().openapi({ description: "Refundable security deposit for this bike type" }),
    transportFee: z.number().openapi({ description: "Transport fee for the requested delivery mode; 0 for pickup" }),
    estimatedTotal: z.number().openapi({
      description: "Display estimate: price + deposit + transportFee. DustJunkie sets the amount it actually charges.",
    }),
    totalCount: z
      .number()
      .int()
      .openapi({ description: "Bikes of this type tracked in the delivery pool, in any status" }),
    ready: z.number().int().openapi({ description: "Bikes of this type ready to ride; 0 means sold out" }),
  })
  .openapi("BikeRentalCatalogItem");

const CatalogResponseSchema = z.object({ items: z.array(CatalogItemSchema) }).openapi("BikeRentalCatalogResponse");

const WaiverSchema = z
  .object({
    version: z.string().openapi({ description: "Waiver version recorded with every request" }),
    text: z.string().openapi({ description: "Full rental agreement and liability waiver" }),
    checkboxes: z.array(z.string()).openapi({ description: "Every box must be accepted to submit a request" }),
  })
  .openapi("BikeRentalWaiver");

// Mirrors portal-data's `myBikeReservationSchema` for the OpenAPI document. The
// router's validation hook reports that schema's messages, and the service
// validates again with it, which also enforces the 10-digit phone rule.
const RequestBodySchema = z
  .object({
    model: z.string().trim().min(1).max(200).openapi({ description: "A `model` from GET /bike-rentals/catalog" }),
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    phone: z.string().trim().min(1).max(30).openapi({ description: "Must contain at least 10 digits" }),
    billingStreet: z.string().trim().min(1).max(200),
    billingCity: z.string().trim().min(1).max(100),
    billingState: z.string().trim().min(1).max(100),
    billingPostalCode: z.string().trim().min(1).max(20),
    billingCountry: z.string().trim().min(1).max(100),
    agreementConfirmed: z
      .literal(true)
      .openapi({ description: "The member accepted the waiver and all of its checkboxes" }),
  })
  .openapi("BikeRentalRequest");

const RequestResultSchema = z
  .object({
    requestId: z.string().nullable().openapi({ description: "DustJunkie's id for the pending request" }),
    status: z.string().nullable(),
    duplicate: z.boolean().optional().openapi({
      description:
        "True when this matched an earlier request for the same member + bike within the short dedupe window (ADR-091) and DustJunkie was not called again.",
    }),
  })
  .openapi("BikeRentalRequestResult");

const ReservationSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string().nullable(),
    reservationType: z.string().nullable(),
    bikeSummary: z.string().nullable().openapi({ description: "Bike description parsed from DustJunkie's notes" }),
    paymentAmount: z.number().nullable(),
    paymentStatus: z.string().nullable(),
    rentalStatus: z.string().nullable(),
    waiverStatus: z.string().nullable(),
    depositStatus: z.string().nullable(),
    deliveryType: z.string().nullable(),
    reservedAt: z.string().nullable(),
  })
  .openapi("BikeRentalReservation");

const ReservationListResponseSchema = z
  .object({ items: z.array(ReservationSchema) })
  .openapi("BikeRentalReservationListResponse");

const InterestedMemberSchema = z
  .object({
    userId: z.string(),
    name: z.string().nullable(),
    email: z.string().nullable(),
    bikeTypePreference: z.string().nullable(),
    arrivalDate: z.string().nullable(),
    unmatchable: z.boolean().openapi({ description: "No email on file, so no reservation can ever match" }),
  })
  .openapi("BikeRentalInterestedMember");

const InterestedResponseSchema = z
  .object({
    year: z.number().int().openapi({ description: "Camp year of the list; for an event, its start year" }),
    eventId: z.string().uuid().nullable().openapi({ description: "Event the list is for; null on the annual path" }),
    items: z.array(InterestedMemberSchema),
  })
  .openapi("BikeRentalInterestedNotReservedResponse");

const errorContent = { content: { "application/json": { schema: ErrorSchema } } };

const orgResponses = {
  401: { ...errorContent, description: "Missing or invalid API key" },
  403: { ...errorContent, description: "Insufficient scope, or DustJunkie bike rentals are not enabled for this camp" },
  429: rateLimit429(ErrorSchema),
};

const memberResponses = {
  ...orgResponses,
  401: { ...errorContent, description: "Missing or invalid API key, or no member token" },
};

const vendorResponse = {
  502: { ...errorContent, description: "DustJunkie is unavailable or returned an unexpected response" },
};

const catalogRoute = createRoute({
  method: "get",
  path: "/bike-rentals/catalog",
  tags: ["Bike Rentals"],
  summary: "List the bookable DustJunkie bike catalog",
  description:
    "Live availability and pricing for the camp's DustJunkie booking options. Requires the members:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      delivery: deliverySchema.optional().openapi({ description: "Delivery pool to count; defaults to camp_delivery" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: CatalogResponseSchema } }, description: "Catalog" },
    400: { ...errorContent, description: "Invalid delivery value" },
    ...orgResponses,
    ...vendorResponse,
  },
});

const waiverRoute = createRoute({
  method: "get",
  path: "/bike-rentals/waiver",
  tags: ["Bike Rentals"],
  summary: "Get the DustJunkie rental agreement and waiver",
  description:
    "The text and checkboxes a member must accept before requesting a bike, and the version recorded with the request. Requires the members:read scope.",
  security: [{ apiKey: [] }],
  responses: {
    200: { content: { "application/json": { schema: WaiverSchema } }, description: "Waiver" },
    ...orgResponses,
  },
});

const requestRoute = createRoute({
  method: "post",
  path: "/bike-rentals/requests",
  tags: ["Bike Rentals"],
  summary: "Request a DustJunkie bike for the acting member",
  description:
    "Submits a camp-delivery reservation request to DustJunkie for the acting member, who must accept the waiver. Price, bike type and frame come from the live catalog. DustJunkie reviews the request and arranges payment; PlayaOS persists only a consent-audit row (ADR-091), never the request. A repeated submit for the same member + bike within a short window returns the earlier request (`duplicate: true`) instead of calling DustJunkie again. Any camp profile may submit, applicants included. There is no memberId: a request is always for the member token's own profile. Requires the members:write scope and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: { content: { "application/json": { schema: RequestBodySchema } }, required: true },
  },
  responses: {
    201: { content: { "application/json": { schema: RequestResultSchema } }, description: "Request submitted" },
    400: {
      ...errorContent,
      description: "Invalid details, waiver not accepted, no email on file, or the model is no longer available",
    },
    404: { ...errorContent, description: "Member not found in this camp" },
    409: { ...errorContent, description: "That bike is sold out" },
    ...memberResponses,
    ...vendorResponse,
  },
});

const reservationsRoute = createRoute({
  method: "get",
  path: "/bike-rentals/reservations",
  tags: ["Bike Rentals"],
  summary: "List DustJunkie reservations",
  description:
    "Newest first, matched to members by email. An admin may omit memberId for the whole camp or name any member; every other role gets only their own reservations and a 403 when naming someone else. Requires the members:read scope and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      memberId: z
        .string()
        .uuid()
        .optional()
        .openapi({ description: "Member profile id. Omitted: the whole camp for admins, yourself for everyone else." }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: ReservationListResponseSchema } }, description: "Reservations" },
    400: { ...errorContent, description: "Malformed memberId" },
    404: { ...errorContent, description: "Member not found in this camp" },
    409: {
      ...errorContent,
      description:
        "Another profile in this camp shares the member's email, so reservations cannot be attributed to one member",
    },
    ...memberResponses,
    ...vendorResponse,
  },
});

const interestedRoute = createRoute({
  method: "get",
  path: "/bike-rentals/interested-not-reserved",
  tags: ["Bike Rentals"],
  summary: "List members who want a bike but have no DustJunkie reservation",
  description:
    "For one event (`eventId`) or camp year (`year`). With neither, uses the camp's configured active camp year, and fails with 400 when none is configured. A year that matches one event reads that event's participants; one that matches several fails with EVENT_REQUIRED. Declined, cancelled and not-attending members are excluded. DustJunkie reservations are camp-wide, so matching is against all of the camp's reservations. Fails when either the interest data or the DustJunkie reservations cannot be read, rather than returning an incomplete list. Requires the members:read scope.",
  security: [{ apiKey: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: InterestedResponseSchema } }, description: "Unreserved members" },
    400: { ...errorContent, description: "Invalid scope, or no scope sent and no active camp year configured" },
    404: { ...errorContent, description: "Event not found" },
    409: eventRequired409,
    500: { ...errorContent, description: "The camp's bike-interest data could not be read" },
    ...orgResponses,
    ...vendorResponse,
  },
});

/**
 * Translate a DustJunkie-backed failure into the API error it should answer as.
 *
 * `errorHandler` returns any `ApiError` before its own Sentry capture, so a
 * vendor outage mapped to 502 must be captured here or Sentry never sees it.
 * The extras carry ids and the path only, never the request body (renter PII).
 * Anything unrecognised, such as a DB failure, is rethrown unchanged to the 500
 * path, which captures it there.
 */
async function callDustjunkie<T>(orgId: string, path: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof DustjunkieNotEnabledError) throw new ForbiddenError(err.message);
    if (err instanceof DustjunkieError) {
      captureException(err, { orgId, path });
      throw new ApiError("DustJunkie is unavailable", "UNKNOWN", 502);
    }
    if (err instanceof PortalValidationError) throw new ValidationError(err.message, err.fields);
    if (err instanceof PortalConflictError) throw new ConflictError(err.message);
    if (err instanceof PortalNotFoundError) throw new ApiError(err.message, "NOT_FOUND", 404);
    throw err;
  }
}

/**
 * Reject a request body that failed the OpenAPI mirror schema.
 *
 * That mirror runs before the handler and carries only Zod's default messages,
 * so this re-parses the raw body with `myBikeReservationSchema` and reports its
 * per-field messages (Waffles' wording). Hono caches the parsed body, and
 * malformed JSON is rejected before the hook runs. `zValidator` awaits the hook,
 * so the thrown `ValidationError` reaches `errorHandler`.
 */
async function rejectRequestBody(c: Context, mirrorError: z.ZodError): Promise<never> {
  const servicePass = myBikeReservationSchema.safeParse(await c.req.json());
  const error = servicePass.success ? mirrorError : servicePass.error;
  const fields = Object.fromEntries(
    Object.entries(z.flattenError(error).fieldErrors).map(([key, msgs]) => [
      key,
      (msgs as string[] | undefined)?.[0] ?? "Invalid",
    ]),
  );
  throw new ValidationError("Please fill in the required details", fields);
}

export const bikeRentalsRouter = new OpenAPIHono();

bikeRentalsRouter.use("*", ...withApiKeyAndMember());

bikeRentalsRouter.openapi(catalogRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { delivery } = c.req.valid("query");
  const items = await callDustjunkie(orgId, c.req.path, () => getBikeRentalCatalog(orgId, delivery));
  return c.json({ items }, 200);
});

bikeRentalsRouter.openapi(waiverRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  // The waiver is DustJunkie's legal text, so a camp without the integration gets a 403, not the text.
  await callDustjunkie(orgId, c.req.path, () => requireDustjunkieConfig(orgId));
  return c.json(
    { version: dustjunkieWaiverVersion(), text: DUSTJUNKIE_WAIVER_TEXT, checkboxes: [...DUSTJUNKIE_WAIVER_CHECKBOXES] },
    200,
  );
});

bikeRentalsRouter.openapi(
  requestRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const result = await callDustjunkie(orgId, c.req.path, () =>
      submitMemberBikeRentalRequest({
        orgId,
        profileId: member.profileId,
        fallbackEmail: member.email,
        input: c.req.valid("json"),
      }),
    );
    return c.json(result, 201);
  },
  // Answer a malformed body with the same `{ error, code }` envelope the service's
  // ValidationError produces. The default hook puts a ZodError object in `error`,
  // which api-client consumers would read as the message.
  (result, c) => (result.success ? undefined : rejectRequestBody(c, result.error)),
);

bikeRentalsRouter.openapi(reservationsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  const target = scopeToMember(c, c.req.valid("query").memberId);
  const scope: BikeRentalReservationScope =
    target === undefined
      ? { scope: "camp" }
      : {
          scope: "member",
          profileId: target,
          // The token's auth email stands in only for the caller's own profile.
          // For another member it would be the admin's address.
          fallbackEmail: target === member.profileId ? member.email : null,
        };
  const items = await callDustjunkie(orgId, c.req.path, () => listBikeRentalReservations(orgId, scope));
  return c.json({ items }, 200);
});

/**
 * Resolve the interest list's scope (ADR-132). No scope means the configured
 * active camp year, which then resolves like any year-only request.
 */
async function resolveBikeInterestScope(
  orgId: string,
  query: { year?: number; eventId?: string },
): Promise<BikeInterestScope> {
  const year = query.year ?? (query.eventId ? undefined : await requireConfiguredCampYear(orgId));
  const scope = await resolveRequestEventScope(orgId, { year, eventId: query.eventId });
  if (scope.kind === "annual") return scope;
  const eventYear = year ?? (scope.event.startDate ? Number(scope.event.startDate.slice(0, 4)) : undefined);
  if (eventYear === undefined) {
    throw new ValidationError("This event has no start date. Assign a start date to the event to read it by eventId", {
      eventId: "Assign a start date to this event",
    });
  }
  return { kind: "event", eventId: scope.event.id, year: eventYear };
}

bikeRentalsRouter.openapi(
  interestedRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const scope = await resolveBikeInterestScope(orgId, c.req.valid("query"));
    const result = await callDustjunkie(orgId, c.req.path, () => listInterestedNotReserved(orgId, scope));
    return c.json(result, 200);
  },
  rejectInvalidScopeParams,
);
