import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { ShiftAdminOperationError } from "@playa-os/portal-data/shifts/admin-operations";
import { getMobileShifts, runMemberShiftAction } from "@playa-os/portal-data/shifts/member-mobile";

import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const errors = { 400: rejected, 401: rejected, 403: rejected, 404: rejected, 409: rejected, 429: rateLimit429(error) };
const mobile = z
  .object({
    shifts: z.array(
      z.object({
        id: z.string(),
        date: z.string(),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
        maxSlots: z.number(),
        type: z.object({ id: z.string(), name: z.string(), description: z.string().nullable() }),
        currentSignups: z.number(),
        isFull: z.boolean(),
        isSignedUp: z.boolean(),
        isEligible: z.boolean(),
        signupId: z.string().optional(),
        signupStatus: z.string().nullable().optional(),
      }),
    ),
    profile: z.object({
      arrivalDate: z.string().nullable(),
      departureDate: z.string().nullable(),
      status: z.string().nullable(),
    }),
  })
  .openapi("MobileShifts");
const get = createRoute({
  method: "get",
  path: "/members/shifts/mobile",
  tags: ["Shifts"],
  summary: "Read member mobile shifts with attendance eligibility",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({ type: z.enum(["available", "my-shifts"]).default("available"), date: z.string().date() }),
  },
  responses: { 200: { description: "Mobile shifts", content: { "application/json": { schema: mobile } } }, ...errors },
});
const post = createRoute({
  method: "post",
  path: "/members/shifts/actions",
  tags: ["Shifts"],
  summary: "Sign yourself up or cancel with the Waffles mobile attendance and capacity rules",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.discriminatedUnion("action", [
            z.object({ action: z.literal("signup"), shiftId: z.string().uuid() }).strict(),
            z.object({ action: z.literal("cancel"), signupId: z.string().uuid() }).strict(),
          ]),
        },
      },
    },
  },
  responses: {
    200: { description: "Saved", content: { "application/json": { schema: z.object({ success: z.literal(true) }) } } },
    ...errors,
  },
});
function reject(error: unknown): never {
  if (error instanceof ShiftAdminOperationError) {
    if (error.code === "not_found") throw new NotFoundError(error.message);
    if (error.code === "conflict") throw new ConflictError(error.message);
    throw new ValidationError(error.message);
  }
  throw error;
}
export const shiftMemberMobileRouter = new OpenAPIHono();
shiftMemberMobileRouter.use("*", ...withApiKeyAndMember());
shiftMemberMobileRouter.openapi(get, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:read");
  const actor = requireMember(c);
  const query = c.req.valid("query");
  try {
    return c.json(await getMobileShifts(orgId, actor.profileId, query.type, query.date), 200);
  } catch (error) {
    return reject(error);
  }
});
shiftMemberMobileRouter.openapi(post, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const actor = requireMember(c);
  try {
    return c.json(await runMemberShiftAction(orgId, actor.profileId, c.req.valid("json")), 200);
  } catch (error) {
    return reject(error);
  }
});
