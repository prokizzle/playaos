import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberShiftView } from "@playa-os/portal-data/shifts/member-view";

import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const response = z
  .object({
    arrivalDate: z.string().nullable(),
    departureDate: z.string().nullable(),
    shifts: z.array(
      z.object({
        signupId: z.string(),
        shiftId: z.string(),
        shiftTypeName: z.string(),
        shiftDate: z.string(),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
        status: z.string().nullable(),
        coworkers: z.array(z.string()),
      }),
    ),
  })
  .openapi("MemberShiftView");
const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const route = createRoute({
  method: "get",
  path: "/members/shifts/view",
  tags: ["Shifts"],
  summary: "Read your published assignments, coworkers and active-year travel dates",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { description: "Member shifts", content: { "application/json": { schema: response } } },
    401: rejected,
    403: rejected,
    429: rateLimit429(error),
  },
});
export const shiftMemberViewRouter = new OpenAPIHono();
shiftMemberViewRouter.use("*", ...withApiKeyAndMember());
shiftMemberViewRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:read");
  const member = requireMember(c);
  return c.json(await getMemberShiftView(orgId, member.profileId), 200);
});
