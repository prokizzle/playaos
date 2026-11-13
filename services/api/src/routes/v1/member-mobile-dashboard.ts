import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute, z } from "@hono/zod-openapi";
import { getMobileMemberDashboard } from "@playa-os/portal-data/members/mobile-dashboard";

import { eventIdField, eventRequired409, eventScopeQuery, rejectInvalidScopeParams } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { memberReadScope, scopeEventId } from "./shared/member-read-scope";
import { rateLimit429 } from "./shared/rate-limit-response";

const text = z.string().nullable();
export const MobileMemberDashboardSchema = z
  .object({
    year: z.number().int(),
    eventId: eventIdField,
    failedSections: z.array(z.enum(["profile", "payment", "documents", "shelter", "shifts", "dates"])),
    profile: z.object({
      id: z.string(),
      name: text,
      email: text,
      role: text,
      status: text,
      playaName: text,
      homeCity: text,
      profilePhotoUrl: text,
      isAttendingThisYear: z.boolean(),
    }),
    hasPaidBaseDues: z.boolean(),
    payment: z
      .object({
        status: text,
        amountOwed: z.number().nullable(),
        amountPaid: z.number().nullable(),
        remaining: z.number().nullable(),
      })
      .nullable(),
    shelter: z.object({ id: z.string(), name: text, type: z.string() }).nullable(),
    upcomingShifts: z.array(
      z.object({
        id: z.string(),
        date: z.string(),
        startTime: z.string(),
        endTime: z.string(),
        type: z.string().optional(),
      }),
    ),
    unsignedDocumentsCount: z.number().int().nonnegative(),
    importantDates: z.array(
      z.object({ id: z.string(), title: z.string(), date: z.string(), description: text, category: text }),
    ),
    referralLink: text,
  })
  .openapi("MobileMemberDashboard");
const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const route = createRoute({
  method: "get",
  path: "/members/me/mobile-dashboard",
  tags: ["Members"],
  summary: "Self-only native member briefing",
  description:
    "Scoped to `eventId`, else an unambiguous `year`, else the configured active camp year (never the server clock). Drafts are admin-only: for anyone else a year leaves its draft events out, and a draft `eventId`, or a `year` that disagrees with `eventId`, is 404. An ambiguous year is 409 EVENT_REQUIRED; an unknown event is 404; no camp year configured is 400.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ dateFrom: z.string().date(), ...eventScopeQuery }) },
  responses: {
    200: {
      description: "Member briefing with independent availability",
      content: { "application/json": { schema: MobileMemberDashboardSchema } },
    },
    400: rejected,
    401: rejected,
    403: rejected,
    404: rejected,
    409: eventRequired409,
    429: rateLimit429(error),
  },
});
export function registerMobileDashboard(router: OpenAPIHono) {
  router.openapi(
    route,
    async (c) => {
      const { orgId } = requireApiScope(c, "members:read");
      const member = requireMember(c);
      const { profileId } = member;
      const { dateFrom, ...params } = c.req.valid("query");
      const scope = await memberReadScope(orgId, params, member);
      const dashboard = await getMobileMemberDashboard(orgId, profileId, dateFrom, scope);
      return c.json(MobileMemberDashboardSchema.parse({ ...dashboard, eventId: scopeEventId(scope) }), 200);
    },
    rejectInvalidScopeParams,
  );
}
