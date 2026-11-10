import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { releaseStuckInvitationDeliveries } from "@playa-os/portal-data/applications/delivery-receipt";
import { SEGMENT_KEYS } from "@playa-os/portal-data/contracts/segments";
import {
  dismissDeliveryLog,
  EmailAdminError,
  emailDeliveryPage,
  retryDeliveryLog,
  retryFailedDeliveries,
} from "@playa-os/portal-data/email/admin-delivery";
import {
  campEmailHistory,
  hasCampEmailSuperCapability,
  sendCampBroadcast,
  setupEmailContacts,
  syncCampEmailTemplates,
  syncEmailContacts,
} from "@playa-os/portal-data/email/admin-marketing";
import {
  type EmailAudienceScope,
  filterNeedsAudienceScope,
  getEmailComposerOptions,
  getEmailRecipients,
} from "@playa-os/portal-data/email/admin-recipients";
import { renderCampEmailCmsPreview } from "@playa-os/portal-data/email/templates-admin";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";

import { ConflictError, EventRequiredError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  type EventScopeOptions,
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  requireConfiguredCampYear,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { description: "Validation error", content: { "application/json": { schema: errorSchema } } },
  401: { description: "Unauthorized", content: { "application/json": { schema: errorSchema } } },
  403: { description: "Forbidden", content: { "application/json": { schema: errorSchema } } },
  404: { description: "Not found", content: { "application/json": { schema: errorSchema } } },
  409: { description: "Conflict", content: { "application/json": { schema: errorSchema } } },
  429: rateLimit429(errorSchema),
};
const common = { tags: ["Emails"], security: [{ apiKey: [], memberToken: [] }] };
const filter = z.object({
  status: z.array(z.string()).optional(),
  paymentStatus: z.array(z.string()).optional(),
  isAttending: z.boolean().optional(),
  isBuildWeek: z.boolean().optional(),
  tagIds: z.array(z.string().uuid()).optional(),
  roles: z.array(z.string()).optional(),
  memberIds: z.array(z.string().uuid()).optional(),
});
const recipient = z.object({ id: z.string(), name: z.string().nullable(), email: z.string() });
const success = z.object({ success: z.literal(true) });
const body = <T extends z.ZodType>(schema: T) => ({ required: true, content: { "application/json": { schema } } });
const response = <T extends z.ZodType>(schema: T) => ({
  200: { description: "Result", content: { "application/json": { schema } } },
  ...errors,
});
const scopedResponse = <T extends z.ZodType>(schema: T) => ({ ...response(schema), 409: eventRequired409 });
const scopeDescription =
  "Payment, attendance and build-week filters and the year-dependent segment counts follow `eventId` or `year` (ADR-132): an event reads its own participants, and an `eventId` always limits recipients to them; a year with no event reads that year's members. With neither, the configured active camp year. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.";

/**
 * Resolve a scope that must exist (ADR-132): with neither param, the configured camp year (400 when
 * none). A send passes `access: "write"`, so an archived event's audience is 403 EVENT_READ_ONLY.
 */
async function requiredAudienceScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<EmailAudienceScope> {
  const scope = await resolveYearedEventScope(orgId, params, options);
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}
/**
 * Composer scope. An unscoped request whose active camp year holds several events gets null
 * year-dependent counts, like a camp with no configured year, so tags and member search still load;
 * an explicit year or eventId keeps the 409 EVENT_REQUIRED.
 */
async function composerScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  unscoped: boolean,
): Promise<EmailAudienceScope | null> {
  try {
    return await requiredAudienceScope(orgId, params);
  } catch (error) {
    if (unscoped && error instanceof EventRequiredError) return null;
    throw error;
  }
}
async function operation<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof EmailAdminError) {
      if (error.code === "not_found") throw new NotFoundError(error.message);
      if (error.code === "conflict") throw new ConflictError(error.message);
      throw new ValidationError(error.message);
    }
    throw error;
  }
}
export const emailsAdminRouter = new OpenAPIHono();
emailsAdminRouter.use("*", ...withApiKeyAndMember());
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/email/recipients",
    description: scopeDescription,
    request: { body: body(filter.extend(eventScopeBody)) },
    responses: scopedResponse(z.array(recipient)),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:read");
    requireAdminMember(c);
    const { year, eventId, ...criteria } = c.req.valid("json");
    // Like a send: a year-only filter that depends on no year is camp-wide, so the preview matches.
    const campWide = !eventId && !filterNeedsAudienceScope(criteria);
    const scope = campWide ? undefined : await requiredAudienceScope(orgId, { year, eventId });
    return c.json(await getEmailRecipients(orgId, criteria, undefined, scope), 200);
  },
  rejectInvalidScopeParams,
);
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/email/composer-options",
    description: `${scopeDescription} When no camp year is configured and no scope is sent, those counts are null.`,
    request: { query: z.object({ q: z.string().max(200).optional(), ...eventScopeQuery }) },
    responses: scopedResponse(
      z.object({
        tags: z.array(z.object({ id: z.string(), name: z.string(), color: z.string(), memberCount: z.number() })),
        members: z.array(recipient),
        segmentCounts: z.record(z.string(), z.number().nullable()),
      }),
    ),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:read");
    requireAdminMember(c);
    const { q, year, eventId } = c.req.valid("query");
    const unscoped = year === undefined && !eventId;
    // Without a scope or a configured camp year, the year-dependent counts are unknown, not the clock year's.
    const active = unscoped ? await getActiveYear(orgId) : null;
    const scope =
      unscoped && !active ? null : await composerScope(orgId, { year: year ?? active?.year, eventId }, unscoped);
    return c.json(await getEmailComposerOptions(orgId, q, scope), 200);
  },
  rejectInvalidScopeParams,
);
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/email/broadcasts",
    request: {
      body: body(
        z
          .object({
            subject: z.string().trim().min(1).max(998),
            body: z.string().min(1).max(200000),
            filter: filter.optional(),
            segmentKey: z.enum(SEGMENT_KEYS).optional(),
            ...eventScopeBody,
          })
          .refine((value) => !value.segmentKey || !value.filter, "Use a filter or segment, not both")
          .refine(
            (value) => !value.segmentKey || !value.eventId,
            "Provider segments are camp-wide; use a filter to target an event",
          ),
      ),
    },
    description: `${scopeDescription} A provider segment is camp-wide: it takes no eventId, and its year only labels the broadcast. A broadcast whose audience is an archived event is 403 EVENT_READ_ONLY (ADR-128); a camp-wide audience is never refused.`,
    responses: {
      ...scopedResponse(
        z.object({
          success: z.literal(true),
          status: z.enum(["queued", "sent"]),
          broadcastId: z.string().uuid(),
          sent: z.number(),
          failed: z.number(),
          total: z.number(),
        }),
      ),
      403: eventReadOnlyOrForbidden403(errorSchema, "Forbidden"),
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:write");
    const actor = requireAdminMember(c);
    const { year, eventId, ...input } = c.req.valid("json");
    // A segment broadcast, or a filter that depends on no year (tags, roles, status, members), is
    // camp-wide: its year only labels the broadcast and never selects an event, so it cannot 409.
    const campWide = input.segmentKey || (!eventId && !filterNeedsAudienceScope(input.filter ?? {}));
    const scope = campWide
      ? { year: year ?? (await requireConfiguredCampYear(orgId)) }
      : await requiredAudienceScope(orgId, { year, eventId }, { access: "write" });
    return c.json(await operation(() => sendCampBroadcast(orgId, actor.profileId, input, scope)), 200);
  },
  rejectInvalidScopeParams,
);
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/email/history",
    description:
      "Broadcast history scoped with `eventId` or `year` (ADR-132). An event lists its own broadcasts plus the year's camp-wide ones (segment sends and broadcasts sent before events existed); another event's broadcasts never appear. A year with no event lists that year's broadcasts. With neither, the configured active camp year (400 when none). An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
    request: { query: z.object(eventScopeQuery) },
    responses: scopedResponse(
      z.object({
        broadcasts: z.array(
          z.object({
            id: z.string(),
            subject: z.string(),
            recipientCount: z.number().nullable(),
            preparationStatus: z.string().nullable(),
            preparationError: z.string().nullable(),
            sentAt: z.string().nullable(),
            senderName: z.string().nullable(),
          }),
        ),
      }),
    ),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:read");
    requireAdminMember(c);
    const scope = await requiredAudienceScope(orgId, c.req.valid("query"));
    return c.json(await campEmailHistory(orgId, scope), 200);
  },
  rejectInvalidScopeParams,
);
/** One `email_retries` row (the single retry system, PLA-801). `templateId` is always null. */
const deliveryLog = z.object({
  id: z.string(),
  recipientEmail: z.string().nullable(),
  subject: z.string(),
  emailType: z.string(),
  templateId: z.string().nullable(),
  status: z.string(),
  error: z.string().nullable(),
  failureClass: z.string().nullable(),
  retryCount: z.number(),
  nextRetryAt: z.string().nullable(),
  sentAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/email/delivery",
    description:
      "Admin delivery tab over email_retries: failed (dead/bounced/complained/suppressed), queued (pending/in_progress), succeeded (delivered after a retry), retried (re-attempted at least once). Success rate counts email_logs sends plus recent failures.",
    request: {
      query: z.object({
        tab: z.enum(["failed", "queued", "succeeded", "retried"]).optional(),
        page: z.coerce.number().int().min(1).optional(),
      }),
    },
    responses: response(
      z.object({
        logs: z.array(deliveryLog),
        totalSent: z.number(),
        succeededSent: z.number(),
        failed: z.number(),
        queued: z.number(),
        retryableCount: z.number(),
        successRate: z.number(),
        tabCounts: z.object({ failed: z.number(), queued: z.number(), succeeded: z.number(), retried: z.number() }),
        tabTotal: z.number(),
        safePage: z.number(),
      }),
    ),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:read");
    requireAdminMember(c);
    return c.json(await emailDeliveryPage(orgId, c.req.valid("query")), 200);
  },
);
for (const action of ["retry", "dismiss"] as const) {
  emailsAdminRouter.openapi(
    createRoute({
      ...common,
      method: "post",
      path: `/email/delivery/{id}/${action}`,
      description:
        action === "retry"
          ? "Make one failed email_retries row due now; the retry executor sends it. Permanent failures are refused."
          : "Stop a pending email_retries row from being sent.",
      request: { params: z.object({ id: z.string().uuid() }) },
      responses: response(success),
    }),
    async (c) => {
      const { orgId } = requireApiScope(c, "emails:write");
      requireAdminMember(c);
      return c.json(
        await operation(() =>
          action === "retry"
            ? retryDeliveryLog(orgId, c.req.valid("param").id)
            : dismissDeliveryLog(orgId, c.req.valid("param").id),
        ),
        200,
      );
    },
  );
}
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/email/delivery/retry",
    description:
      "Run this camp's due email_retries rows through the retry executor now. `skipped` is the number still pending afterwards.",
    responses: response(z.object({ retried: z.number(), skipped: z.number() })),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:write");
    requireAdminMember(c);
    return c.json(await retryFailedDeliveries(orgId), 200);
  },
);
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/email/templates/{id}/cms-preview",
    request: { params: z.object({ id: z.string() }) },
    responses: response(
      z.object({
        html: z.string(),
        cmsAvailable: z.boolean(),
        storyId: z.number().nullable(),
        templateContent: z.unknown().nullable(),
        baseContent: z.unknown(),
      }),
    ),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:read");
    requireAdminMember(c);
    const preview = await renderCampEmailCmsPreview(orgId, c.req.valid("param").id);
    if (!preview) throw new NotFoundError("Email template");
    return c.json(preview, 200);
  },
);
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/email/contacts/sync",
    description:
      "Sync this camp's active/approved members into its own Resend account (properties + managed segments). The scope-dependent properties and segments (dues, RV fees, ticket, attendance, build week) follow `eventId` or `year` (ADR-132): an event writes its own suffixed properties (`is_attending_<slug letters and digits>_<first 8 hex of the event id>`) into the segments its setup created, so two events never share one; a year with no event writes the unsuffixed properties as before, and only for the configured active camp year (another year is 400, since the annual dues view reads only that year). With neither, the configured active camp year; a year matching several events is 409 EVENT_REQUIRED. `allMembers` and `admins` stay camp-wide. Each call works for a bounded time. When it stops at that limit it returns `skipped: true` and an opaque `cursor`; send it back as the `cursor` query parameter on the next call to resume after the last processed member (members are processed in a stable order) rather than starting over, and repeat until a response has `skipped: false` and `cursor: null`, which means the sync is complete. `synced`/`failed` count this call only. Omit `cursor` to start a fresh sync.",
    request: {
      query: z.object({
        ...eventScopeQuery,
        cursor: z
          .string()
          .min(1)
          .max(512)
          .optional()
          .describe(
            "Opaque `cursor` from a previous partial sync response, to resume it. It must come from a sync of the same scope; a cursor from before scoped sync is refused.",
          ),
      }),
    },
    responses: scopedResponse(
      z.object({
        synced: z.number(),
        failed: z.number(),
        skipped: z.boolean(),
        cursor: z
          .string()
          .nullable()
          .describe("Pass back as `cursor` to resume a partial sync; null once the sync is complete."),
        message: z.string(),
      }),
    ),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:write");
    const actor = requireAdminMember(c);
    if (!(await hasCampEmailSuperCapability(orgId, actor.profileId)))
      throw new ForbiddenError("Super admin access required");
    const { cursor, year, eventId } = c.req.valid("query");
    const scope = await requiredAudienceScope(orgId, { year, eventId });
    return c.json(await operation(() => syncEmailContacts(orgId, scope, { cursor: cursor ?? null })), 200);
  },
  rejectInvalidScopeParams,
);
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/email/delivery/applications/{applicationId}/release",
    description:
      "Recovery for an interview invitation stuck behind an uncertain or abandoned delivery claim. Check the email provider first: after release the next invite attempt sends again (Resend still de-duplicates a re-send of an accepted message for 24 hours). Accepted deliveries are never released.",
    request: { params: z.object({ applicationId: z.string().uuid() }) },
    responses: response(z.object({ released: z.number() })),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:write");
    requireAdminMember(c);
    return c.json({ released: await releaseStuckInvitationDeliveries(orgId, c.req.valid("param").applicationId) }, 200);
  },
);
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/email/contacts/setup",
    description:
      "Create this camp's Resend contact properties and segments for one scope (ADR-132). A year with no event creates every segment, as before events existed. An `eventId` creates that event's own dues, RV fees, ticket and build-week segments, named with the event, and its suffixed properties; the camp-wide `allMembers` and `admins` segments are created only if missing. A year with no event must be the configured active camp year (another year is 400). With neither, the configured active camp year; a year matching several events is 409 EVENT_REQUIRED. Each scope's segment ids are stored separately, so setting up one event never replaces another's.",
    request: { query: z.object(eventScopeQuery) },
    responses: scopedResponse(
      z.object({
        segmentIds: z.record(z.string(), z.string()),
        failedSegments: z.array(z.string()),
        scope: z.string().describe("The stored scope: `event:<id>` or `year:<n>`."),
      }),
    ),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:write");
    const actor = requireAdminMember(c);
    if (!(await hasCampEmailSuperCapability(orgId, actor.profileId)))
      throw new ForbiddenError("Super admin access required");
    const scope = await requiredAudienceScope(orgId, c.req.valid("query"));
    return c.json(await operation(() => setupEmailContacts(orgId, scope)), 200);
  },
  rejectInvalidScopeParams,
);
emailsAdminRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/email/templates/sync",
    responses: response(
      z.array(
        z.object({ id: z.string(), name: z.string(), previewId: z.string(), action: z.enum(["created", "updated"]) }),
      ),
    ),
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "emails:write");
    const actor = requireAdminMember(c);
    if (!(await hasCampEmailSuperCapability(orgId, actor.profileId)))
      throw new ForbiddenError("Super admin access required");
    return c.json(await operation(() => syncCampEmailTemplates(orgId)), 200);
  },
);
