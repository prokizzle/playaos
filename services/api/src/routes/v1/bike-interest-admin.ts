import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { listAdminBikeInterest } from "@playa-os/portal-data/queries/bike-interest-admin";
import { listAdminBikeInterestForEvent } from "@playa-os/portal-data/queries/bike-interest-admin-event";

import {
  eventIdField,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  requireConfiguredCampYear,
  resolveOptionalEventStorageYear,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const nullableString = z.string().nullable();
const rowSchema = z
  .object({
    userId: z.string(),
    wantsBikeRental: z.boolean().nullable(),
    bikeTypePreference: nullableString,
    arrivalDate: nullableString,
    attendanceResponse: nullableString,
    transportMode: nullableString,
    shelterWizardDone: z.boolean().nullable(),
    hasConfirmedShelter: z.boolean(),
    hasUnsignedDocuments: z.boolean(),
    profiles: z
      .object({
        name: nullableString,
        email: nullableString,
        firstName: nullableString,
        lastName: nullableString,
        phone: nullableString,
        emergencyContactName: nullableString,
        emergencyContactPhone: nullableString,
        dietaryRestrictions: z.array(z.string()).nullable(),
        tshirtSize: nullableString,
        onboardingPasswordDone: z.boolean().nullable(),
      })
      .nullable(),
  })
  .openapi("AdminBikeInterest");
const errorSchema = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "get",
  path: "/admin/bikes/interest",
  tags: ["Bikes"],
  summary: "Get admin bike survey interest and readiness",
  description:
    "Requires members:read and an active admin member token. Includes contacts and onboarding readiness for survey nudges. Declined attendance is excluded; unknown bike preference values are preserved. Scope with `eventId` (that event's participation rows) or `year`: a year with exactly one event reads that event, a year with none reads the annual rows, and a year with several is 409 EVENT_REQUIRED. With neither, the camp's active year is used. Broken required documents with no usable content/file/URL are excluded from unsigned-document readiness.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery).strict() },
  responses: {
    200: {
      description: "Bike interest/readiness rows",
      content: {
        "application/json": {
          schema: z.object({ year: z.number().int(), eventId: eventIdField, data: z.array(rowSchema) }),
        },
      },
    },
    400: {
      description: "Invalid year or eventId, they disagree, or an undated event sent without year",
      content: { "application/json": { schema: errorSchema } },
    },
    401: { description: "Member authentication required", content: { "application/json": { schema: errorSchema } } },
    403: {
      description: "Active admin and read scope required",
      content: { "application/json": { schema: errorSchema } },
    },
    404: { description: "Event not found", content: { "application/json": { schema: errorSchema } } },
    409: eventRequired409,
    429: rateLimit429(errorSchema),
  },
});
export const bikeInterestAdminRouter = new OpenAPIHono();
bikeInterestAdminRouter.use("*", ...withApiKeyAndMember());
bikeInterestAdminRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    const query = c.req.valid("query");
    // Neither param: the configured camp year, resolved before choosing a reader so a year with an
    // event reads that event's shelters and documents, not only the year's annual rows.
    const params =
      query.year === undefined && !query.eventId ? { year: await requireConfiguredCampYear(orgId) } : query;
    const scope = await resolveOptionalEventStorageYear(orgId, params);
    const year = scope.year ?? (await requireConfiguredCampYear(orgId));
    const data = scope.eventId
      ? await listAdminBikeInterestForEvent(orgId, scope.eventId, year)
      : await listAdminBikeInterest(orgId, year);
    return c.json({ year, eventId: scope.eventId ?? null, data }, 200);
  },
  rejectInvalidScopeParams,
);
