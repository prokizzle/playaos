import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  memberOnboardingUpdateSchema,
  updateMemberOnboarding,
  writesParticipation,
} from "@playa-os/portal-data/members/onboarding-update";

import { NotFoundError, ValidationError } from "../../lib/errors";
import { configuredCampYear, resolveEmbedEventIdentity } from "../../lib/event-scope";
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
    "Requires members:write and a member token. Participation fields (transportMode, attendanceResponse, shelterWizardDone) are written to the request's event scope (ADR-132): `eventId`, or the requested `year` (else the camp's active year) resolved like any year request, so a year with one visible event writes that event's participation and a year with several is 409 EVENT_REQUIRED. A year with no event writes its annual row. Password completion records a dismissed gate; passwords are changed through Supabase Auth.",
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
    403: {
      content: { "application/json": { schema: errorSchema } },
      description: "Insufficient scope, or the event is archived",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Member or event not found, or no participation in the event",
    },
    409: {
      content: { "application/json": { schema: errorSchema } },
      description: "EVENT_REQUIRED: the year matches several events",
    },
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
  const year = payload.year ?? (payload.eventId ? null : await configuredCampYear(orgId));
  // Participation fields follow the request's event scope, as a member sees it (drafts are 404,
  // an archived event is 403): an event year is never written as the legacy year (playa-0i3qp.11.100).
  // The event write needs only the event's identity, so an undated event resolves without a year.
  const scope =
    writesParticipation(payload) && (year !== null || payload.eventId)
      ? await resolveEmbedEventIdentity(
          orgId,
          { year: year ?? undefined, eventId: payload.eventId },
          { access: "write" },
        )
      : null;
  const result = await updateMemberOnboarding({
    orgId,
    profileId: member.profileId,
    payload,
    year: scope ? scope.year : year,
    ...(scope?.kind === "event" ? { eventId: scope.event.id } : {}),
  });
  if (!result.ok) {
    if (result.code === "not_found") throw new NotFoundError("Member");
    throw new ValidationError(result.error);
  }
  // A participation write reports the year it was written for: the resolved scope's year. The
  // writer reports only a legacy mapping's year, which an unmapped event lacks. A profile-only
  // receipt is unchanged.
  const receiptYear = scope ? (scope.year ?? result.value.year) : result.value.year;
  return c.json({ ...result.value, year: receiptYear }, 200);
});
