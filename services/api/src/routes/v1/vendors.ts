import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getVendorById, listVendors } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  eventScopeYear,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const VENDOR_TYPES = ["contractor", "on_playa"] as const;
const SERVICE_TYPES = [
  "power",
  "water",
  "sanitation",
  "waste",
  "rental",
  "food",
  "supplies",
  "entertainment",
  "other",
] as const;

const VendorSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    name: z.string(),
    contactName: z.string().nullable(),
    contactEmail: z.string().nullable(),
    contactPhone: z.string().nullable(),
    serviceType: z.string(),
    vendorType: z.string().nullable(),
    year: z.number().int(),
    website: z.string().nullable(),
    onPlayaAddress: z.string().nullable(),
    notes: z.string().nullable(),
    contractUrl: z.string().nullable(),
  })
  .openapi("Vendor");

const VendorListResponseSchema = paginatedResponse(VendorSchema, "VendorListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("VendorError");

const vendorIdParam = z.object({ id: z.string().uuid().openapi({ description: "Vendor ID (uuid)" }) });

const listRoute = createRoute({
  method: "get",
  path: "/vendors",
  tags: ["Vendors"],
  summary: "List vendors",
  description:
    "Returns camp vendors. Requires the vendors:read scope. Vendors belong to the organization and are shared across events. Scope with `eventId` or `year` (ADR-132): an event lists the vendors with a quote or payment for that event, plus the year's vendors with no event-attributed quote or payment yet (never a vendor engaged only for another event); a year with no event lists vendors by their camp year; with neither, every vendor. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      ...eventScopeQuery,
      vendorType: z.enum(VENDOR_TYPES).optional().openapi({ description: "Filter by vendor type" }),
      serviceType: z.enum(SERVICE_TYPES).optional().openapi({ description: "Filter by service type" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: VendorListResponseSchema } }, description: "List of vendors" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope or filter" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/vendors/{id}",
  tags: ["Vendors"],
  summary: "Get a vendor",
  description: "Requires the vendors:read scope.",
  security: [{ apiKey: [] }],
  request: { params: vendorIdParam },
  responses: {
    200: { content: { "application/json": { schema: VendorSchema } }, description: "Vendor" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Vendor not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const vendorsRouter = new OpenAPIHono();

// Org-level (ADR-086): vendors, not per-member data — no member token.
vendorsRouter.use("*", ...withApiKey());

function serializeVendor(row: NonNullable<Awaited<ReturnType<typeof getVendorById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    contactName: row.contactName,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    serviceType: row.serviceType,
    vendorType: row.vendorType,
    year: row.year,
    website: row.website,
    onPlayaAddress: row.onPlayaAddress,
    notes: row.notes,
    contractUrl: row.contractUrl,
  };
}

vendorsRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "vendors:read");
    const { year, eventId, vendorType, serviceType, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    // Neither param is the documented organization-wide read.
    const scope = year === undefined && !eventId ? undefined : await resolveRequestEventScope(orgId, { year, eventId });
    const filter =
      scope?.kind === "event"
        ? { eventId: scope.event.id, year: await eventScopeYear(orgId, scope.event, year) }
        : { year: scope?.year };
    const rows = await listVendors(orgId, { ...filter, vendorType, serviceType, limit: limit + 1, offset });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data.map(serializeVendor), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

vendorsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "vendors:read");
  const { id } = c.req.valid("param");
  const vendor = await getVendorById(id, orgId);
  if (!vendor) throw new NotFoundError("Vendor", id);
  return c.json(serializeVendor(vendor), 200);
});
