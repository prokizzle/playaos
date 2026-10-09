import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { listAdminBikeInterest } from "@playa-os/portal-data/queries/bike-interest-admin";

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
    "Requires members:read and an active admin member token. Includes contacts and onboarding readiness for survey nudges. Declined attendance is excluded; unknown bike preference values are preserved. Year defaults to the camp's active year. Broken required documents with no usable content/file/URL are excluded from unsigned-document readiness.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ year: z.coerce.number().int().min(2000).max(2200).optional() }).strict() },
  responses: {
    200: {
      description: "Bike interest/readiness rows",
      content: { "application/json": { schema: z.object({ year: z.number().int(), data: z.array(rowSchema) }) } },
    },
    400: { description: "Invalid year", content: { "application/json": { schema: errorSchema } } },
    401: { description: "Member authentication required", content: { "application/json": { schema: errorSchema } } },
    403: {
      description: "Active admin and read scope required",
      content: { "application/json": { schema: errorSchema } },
    },
    429: rateLimit429(errorSchema),
  },
});
export const bikeInterestAdminRouter = new OpenAPIHono();
bikeInterestAdminRouter.use("*", ...withApiKeyAndMember());
bikeInterestAdminRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireAdminMember(c);
  const year = c.req.valid("query").year ?? (await getActiveCampYear(orgId));
  return c.json({ year, data: await listAdminBikeInterest(orgId, year) }, 200);
});
