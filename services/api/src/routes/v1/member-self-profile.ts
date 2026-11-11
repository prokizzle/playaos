import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  findMemberReferrers,
  getMemberReferrer,
  getMemberSelfProfile,
  memberSelfProfilePatchSchema,
  memberSelfProfileSchema,
  updateMemberSelfProfile,
} from "@playa-os/portal-data/members/self-profile";
import { updateMemberSelfProfileForEvent } from "@playa-os/portal-data/members/self-profile-event";

import { NotFoundError, ValidationError } from "../../lib/errors";
import {
  configuredCampYear,
  type EventStorageScopeOptions,
  eventIdField,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveOptionalEventStorageYear,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, type MemberContext, requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid profile fields" },
  401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: errorSchema } }, description: "Insufficient scope" },
  404: { content: { "application/json": { schema: errorSchema } }, description: "Member not found" },
  429: rateLimit429(errorSchema),
};
const scopeErrors = {
  ...errors,
  403: {
    content: { "application/json": { schema: errorSchema } },
    description: "Insufficient scope, or EVENT_READ_ONLY: the event is archived",
  },
  400: {
    content: { "application/json": { schema: errorSchema } },
    description:
      "Invalid profile fields, or invalid scope params (for an admin, an `eventId` that disagrees with `year`)",
  },
  404: {
    content: { "application/json": { schema: errorSchema } },
    description:
      "Member not found, or event not found. For a non-admin member also a draft event, or an `eventId` that disagrees with `year` (a 400 would confirm a hidden event, ADR-128)",
  },
  409: eventRequired409,
};
const scopeDescription =
  "Scoped by `eventId`, or by `year` when exactly one event matches it (ADR-132). With neither, the org's active camp year, as before.";
const profileResponseSchema = memberSelfProfileSchema.extend({ eventId: eventIdField });
const security = [{ apiKey: [], memberToken: [] }];
const getRoute = createRoute({
  method: "get",
  path: "/members/me/profile",
  tags: ["Members"],
  summary: "Read the acting member's editable profile and travel state",
  description: `${scopeDescription} With an explicit \`eventId\`, \`campYear\` holds that event's travel state, or null for a non-participant (no participation, or a declined or cancelled one); a draft event is 404 unless the member is an active admin. A \`year\` alone reads the annual row, the one a year-only PATCH writes, even when that year resolves to one event. \`yearsAttended\` stays annual.`,
  security,
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: profileResponseSchema } }, description: "Member profile" },
    ...scopeErrors,
  },
});
const patchRoute = createRoute({
  method: "patch",
  path: "/members/me/profile",
  tags: ["Members"],
  summary: "Atomically update the acting member's profile, attendance history and camp-year travel fields",
  description: `${scopeDescription} With an explicit \`eventId\` the travel fields write that event's participation, and a draft event is 404 unless the member is an active admin; a \`year\` alone writes the annual row, even when that year resolves to one event. Refused with 400 rather than dropped: \`yearsAttended\` (annual only), camp-detail fields on an event without camp logistics, and a member with no participation in the event. An archived event answers 403 EVENT_READ_ONLY.`,
  security,
  request: { body: { required: true, content: { "application/json": { schema: memberSelfProfilePatchSchema } } } },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ profileId: z.string(), year: z.number().nullable(), eventId: eventIdField }),
        },
      },
      description: "Updated member",
    },
    ...scopeErrors,
  },
});
const referrerSchema = z.object({ id: z.string(), name: z.string().nullable() });
const referrersRoute = createRoute({
  method: "get",
  path: "/members/me/referrers",
  tags: ["Members"],
  summary: "Search eligible camp referrers by name",
  security,
  request: { query: z.object({ q: z.string().max(200) }) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ data: z.array(referrerSchema) }) } },
      description: "Eligible referrers",
    },
    ...errors,
  },
});
const referrerRoute = createRoute({
  method: "get",
  path: "/members/me/referrers/{id}",
  tags: ["Members"],
  summary: "Read a camp referrer's display name",
  security,
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: referrerSchema } }, description: "Referrer" },
    ...errors,
  },
});
/**
 * Drafts are admin-only (ADR-128, playa-0i3qp.11.3.18). A non-admin naming a draft `eventId` gets
 * 404, as on the other member-facing v1 routes. Only the `eventId` path reads or writes the event,
 * so a year-only request still resolves (it reads the annual row either way), but its 409 lists
 * published events only.
 */
function eventVisibility(member: MemberContext, eventId: string | undefined): EventStorageScopeOptions {
  if (isActiveAdminMember(member)) return {};
  return eventId === undefined ? { hideDraftCandidates: true } : { seesDrafts: false };
}

export const memberSelfProfileRouter = new OpenAPIHono();
memberSelfProfileRouter.use("*", ...withApiKeyAndMember());
memberSelfProfileRouter.openapi(
  getRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    // No `year` and no `eventId` reads the configured camp year's annual row; with none configured
    // the profile still reads, without travel state (ADR-132). A sent param resolves (foreign event 404,
    // ambiguous year 409, mismatch 400). An event's year is its storage camp year, the year the
    // writer carries annual values from, not its start year (#2366 review).
    const query = c.req.valid("query");
    const resolved = await resolveOptionalEventStorageYear(orgId, query, eventVisibility(member, query.eventId));
    // Only an explicit `eventId` reads event participation. A year alone reads the annual row, the
    // row a year-only PATCH writes, even when the year resolves to one event; otherwise a year-only
    // save to an unmapped event would never read back (ADR-132, #2366 review).
    const scope =
      query.eventId !== undefined
        ? { year: resolved.year ?? null, eventId: resolved.eventId }
        : { year: query.year ?? (await configuredCampYear(orgId)) };
    const result = await getMemberSelfProfile(orgId, member.profileId, scope);
    if (!result) throw new NotFoundError("Member");
    return c.json(profileResponseSchema.parse({ ...result, eventId: scope.eventId ?? null }), 200);
  },
  rejectInvalidScopeParams,
);
memberSelfProfileRouter.openapi(patchRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const body = c.req.valid("json");
  // Without scope params the annual writer gets the configured camp year (ADR-132). An event
  // answers with its storage camp year, as the read does.
  const scope = await resolveOptionalEventStorageYear(
    orgId,
    { year: body.year, eventId: body.eventId },
    { access: "write", ...eventVisibility(member, body.eventId) },
  );
  // The event path only for an explicit `eventId` (ADR-132: a year never upgrades into event
  // scope). A year-only PATCH still resolves, so an ambiguous year stays 409, but writes the annual
  // row even when the year resolves to one event; the main-event mirror carries it there. This keeps
  // callers that always send `year` with attendance history, such as Wafflecamp, working (#2366).
  const result =
    body.eventId !== undefined && scope.eventId !== undefined && scope.year !== undefined
      ? await updateMemberSelfProfileForEvent(
          orgId,
          member.profileId,
          { eventId: scope.eventId, year: scope.year },
          body,
        )
      : await updateMemberSelfProfile(orgId, member.profileId, body, body.year ?? (await configuredCampYear(orgId)));
  if (!result.ok) {
    if (result.code === "not_found") throw new NotFoundError("Member");
    throw new ValidationError(result.error);
  }
  return c.json({ eventId: null, ...result.value }, 200);
});
memberSelfProfileRouter.openapi(referrersRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  return c.json({ data: await findMemberReferrers(orgId, member.profileId, c.req.valid("query").q) }, 200);
});
memberSelfProfileRouter.openapi(referrerRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireMember(c);
  const result = await getMemberReferrer(orgId, c.req.valid("param").id);
  if (!result) throw new NotFoundError("Referrer");
  return c.json(result, 200);
});
