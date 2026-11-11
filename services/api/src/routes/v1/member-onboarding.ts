import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { memberOnboardingUpdateSchema, updateMemberOnboarding } from "@playa-os/portal-data/members/onboarding-update";

import { NotFoundError, ValidationError } from "../../lib/errors";
import { configuredCampYear } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const updateRoute = createRoute({
  method: "patch",
  path: "/members/me/onboarding",
  tags: ["Members"],
  summary: "Update the acting member's onboarding profile and camp-year state",
  description:
    "Requires members:write and a member token. Yearly fields use the requested camp year or the camp's active year. Password completion records a dismissed gate; passwords are changed through Supabase Auth.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: memberOnboardingUpdateSchema } } } },
  responses: {
    200: {
      content: {
        "application/json": { schema: z.object({ profileId: z.string(), year: z.number().int().nullable() }) },
      },
      description: "Updated member",
    },
    400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid fields or no camp year" },
    401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: errorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: errorSchema } }, description: "Member not found" },
    429: rateLimit429(errorSchema),
  },
});

export const memberOnboardingRouter = new OpenAPIHono();
memberOnboardingRouter.use("*", ...withApiKeyAndMember());
memberOnboardingRouter.openapi(updateRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const payload = c.req.valid("json");
  // The configured camp year is the default (ADR-132); portal-data never reads one itself.
  const year = payload.year ?? (await configuredCampYear(orgId));
  const result = await updateMemberOnboarding({ orgId, profileId: member.profileId, payload, year });
  if (!result.ok) {
    if (result.code === "not_found") throw new NotFoundError("Member");
    throw new ValidationError(result.error);
  }
  return c.json(result.value, 200);
});
