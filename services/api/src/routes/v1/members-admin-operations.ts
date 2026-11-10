import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getAdminMemberExport } from "@playa-os/portal-data/members/admin-export";
import { adminImportOperationSchema, runAdminImportOperation } from "@playa-os/portal-data/members/admin-import";
import {
  AdminMemberError,
  getAdminMemberDetail,
  getAdminMemberHistory,
  runAdminMemberOperation,
} from "@playa-os/portal-data/members/admin-operations";
import { adminMemberOperationSchema } from "@playa-os/portal-data/members/admin-operations-schema";
import { memberSelfProfileSchema } from "@playa-os/portal-data/members/self-profile";
import { ValidationError as PortalValidationError } from "@playa-os/portal-infra/errors";

import { ApiError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  eventIdField,
  eventRequired409,
  eventRequiredOrConflict409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
  resolveYearedEventScope,
  type YearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid input" },
  401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: errorSchema } }, description: "Not found" },
  409: { content: { "application/json": { schema: errorSchema } }, description: "Conflict" },
  429: rateLimit429(errorSchema),
};
const common = { tags: ["Members"], security: [{ apiKey: [], memberToken: [] }] };
const scoped = { ...errors, 409: eventRequired409 };
const SCOPE_NOTE =
  "Pass `eventId`, or `year` for a year with one event (ADR-132). With neither, the configured active camp year is used; 400 when none is configured. A year with several events returns 409 `EVENT_REQUIRED`.";

/** A resolved scope as portal-data takes it: the event plus its camp year, or the annual year. */
const adminDetailSchema = memberSelfProfileSchema.extend({ eventId: eventIdField });
function readScope(scope: YearedEventScope) {
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}
/**
 * The event or annual year a request names. A sent `eventId` resolves by identity, so an undated
 * event needs no year; only a request with neither param falls back to the configured active year.
 */
async function resolveIdentityScope(
  orgId: string,
  params: { year?: number; eventId?: string },
): Promise<{ eventId: string } | { year: number }> {
  const scope =
    params.year === undefined && !params.eventId
      ? await resolveYearedEventScope(orgId, params)
      : await resolveRequestEventScope(orgId, params);
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year };
}
const ADMIN_MEMBER_ERRORS = {
  validation: ["VALIDATION", 400],
  not_found: ["NOT_FOUND", 404],
  participation_not_found: ["PARTICIPATION_NOT_FOUND", 404],
  forbidden: ["FORBIDDEN", 403],
  conflict: ["CONFLICT", 409],
} as const;
async function operation<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AdminMemberError) {
      const [code, status] = ADMIN_MEMBER_ERRORS[error.code];
      throw new ApiError(error.message, code, status);
    }
    // portal-data's writers throw the portal ValidationError (e.g. arrival after departure); it is
    // not an ApiError, so unmapped it would reach the client as a 500.
    if (error instanceof PortalValidationError) throw new ValidationError(error.message, error.fields);
    throw error;
  }
}
export const membersAdminOperationsRouter = new OpenAPIHono();
membersAdminOperationsRouter.use("*", ...withApiKeyAndMember());
membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/members/admin/operation",
    description: `The attendance, profile and bike_interest actions write one participation. ${SCOPE_NOTE} An event edit for a member with no participation in that event returns 404 \`PARTICIPATION_NOT_FOUND\`; it never creates one.`,
    request: { body: { required: true, content: { "application/json": { schema: adminMemberOperationSchema } } } },
    responses: {
      ...errors,
      409: eventRequiredOrConflict409(errorSchema, "Conflict"),
      200: {
        description: "Updated",
        content: {
          "application/json": {
            schema: z.object({
              success: z.literal(true),
              profileId: z.string().optional(),
              year: z.number().optional(),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const actor = requireAdminMember(c);
    return c.json(
      await operation(() =>
        runAdminMemberOperation({ orgId, profileId: actor.profileId }, c.req.valid("json"), (params) =>
          resolveIdentityScope(orgId, params),
        ),
      ),
      200,
    );
  },
);
membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/members/admin/import-operation",
    request: { body: { required: true, content: { "application/json": { schema: adminImportOperationSchema } } } },
    responses: {
      ...errors,
      200: {
        description: "Import or invitation result",
        content: {
          "application/json": {
            schema: z.object({
              duplicates: z.array(z.string()).optional(),
              created: z.number().optional(),
              failed: z.number().optional(),
              errors: z.array(z.string()).optional(),
              createdRows: z.array(z.object({ index: z.number(), profileId: z.string() })).optional(),
              sent: z.number().optional(),
              skipped: z.number().optional(),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const actor = requireAdminMember(c);
    return c.json(
      await operation(() => runAdminImportOperation({ orgId, profileId: actor.profileId }, c.req.valid("json"))),
      200,
    );
  },
);
membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/members/admin/{id}/detail",
    description: `On an event, \`campYear\` holds that event's participation under the same field names, or null when the member has none. ${SCOPE_NOTE}`,
    request: {
      params: z.object({ id: z.string().uuid() }),
      query: z.object(eventScopeQuery),
    },
    responses: {
      ...scoped,
      200: {
        description: "Member profile and travel fields",
        content: { "application/json": { schema: adminDetailSchema } },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    const scope = await resolveYearedEventScope(orgId, c.req.valid("query"));
    const result = await getAdminMemberDetail(orgId, c.req.valid("param").id, readScope(scope));
    if (!result) throw new NotFoundError("Member");
    // The resolved event, as the self-profile read returns it: the same MemberProfileDetails shape.
    const eventId = scope.kind === "event" ? scope.event.id : null;
    return c.json(adminDetailSchema.parse({ ...result, eventId }), 200);
  },
  rejectInvalidScopeParams,
);
membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/members/admin/{id}/history",
    request: { params: z.object({ id: z.string().uuid() }) },
    responses: {
      ...errors,
      200: {
        description: "Profile edit history",
        content: {
          "application/json": {
            schema: z.object({
              data: z.array(
                z.object({ id: z.string(), editorName: z.string(), changes: z.unknown(), createdAt: z.string() }),
              ),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    return c.json({ data: await getAdminMemberHistory(orgId, c.req.valid("param").id) }, 200);
  },
);

membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/members/admin/export",
    description: `An event exports its own dues lines, shelters and participations; a year with no event reads only rows with no event. ${SCOPE_NOTE}`,
    request: { query: z.object(eventScopeQuery) },
    responses: {
      ...scoped,
      200: {
        description: "Member contact export",
        content: {
          "application/json": {
            schema: z.object({
              data: z.array(
                z.object({
                  email: z.string().nullable(),
                  firstName: z.string().nullable(),
                  lastName: z.string().nullable(),
                  status: z.string().nullable(),
                  role: z.string().nullable(),
                  hasPaidBaseDues: z.boolean(),
                  hasPaidRvDues: z.boolean(),
                  ownsRvShelter: z.boolean(),
                  shelterType: z.string().nullable(),
                  isAttending: z.boolean(),
                }),
              ),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    return c.json(
      { data: await getAdminMemberExport(orgId, await resolveIdentityScope(orgId, c.req.valid("query"))) },
      200,
    );
  },
  rejectInvalidScopeParams,
);
