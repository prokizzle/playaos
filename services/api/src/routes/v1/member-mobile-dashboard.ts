import type { OpenAPIHono } from "@hono/zod-openapi";
import { createRoute, z } from "@hono/zod-openapi";
import { getMobileMemberDashboard, MissingMobileCampYearError } from "@playa-os/portal-data/members/mobile-dashboard";

import { ConflictError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { rateLimit429 } from "./shared/rate-limit-response";

const text = z.string().nullable();
export const MobileMemberDashboardSchema = z
  .object({
    year: z.number().int(),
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
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ dateFrom: z.string().date() }) },
  responses: {
    200: {
      description: "Member briefing with independent availability",
      content: { "application/json": { schema: MobileMemberDashboardSchema } },
    },
    400: rejected,
    401: rejected,
    403: rejected,
    409: rejected,
    429: rateLimit429(error),
  },
});
export function registerMobileDashboard(router: OpenAPIHono) {
  router.openapi(route, async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const { profileId } = requireMember(c);
    try {
      return c.json(
        MobileMemberDashboardSchema.parse(
          await getMobileMemberDashboard(orgId, profileId, c.req.valid("query").dateFrom),
        ),
        200,
      );
    } catch (error) {
      if (error instanceof MissingMobileCampYearError) throw new ConflictError(error.message);
      throw error;
    }
  });
}
