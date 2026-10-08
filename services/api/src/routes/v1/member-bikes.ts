import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberFleetStatus, MemberBikeError, reserveMemberFleetBike } from "@playa-os/portal-data/members/bikes";

import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: error } }, description: "Invalid input" },
  401: { content: { "application/json": { schema: error } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: error } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: error } }, description: "Not found" },
  409: { content: { "application/json": { schema: error } }, description: "Active reservation exists" },
  429: rateLimit429(error),
};
const getRoute = createRoute({
  method: "get",
  path: "/members/me/bikes",
  tags: ["Bikes"],
  summary: "Read acting member's fleet bike choices, rental and waiver state",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ year: z.coerce.number().int().optional() }) },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            bikeTypes: z.array(
              z.object({ id: z.string(), name: z.string(), description: z.string().nullable(), available: z.number() }),
            ),
            rental: z
              .object({
                id: z.string(),
                status: z.string(),
                bikeType: z.string().nullable(),
                bikeNumber: z.string().nullable(),
              })
              .nullable(),
            hasSignedWaiver: z.boolean(),
            year: z.number(),
          }),
        },
      },
      description: "Member bike data",
    },
    ...errors,
  },
});
const reserveRoute = createRoute({
  method: "post",
  path: "/members/me/bikes",
  tags: ["Bikes"],
  summary: "Reserve a camp fleet bike for the acting member",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({ bikeTypeId: z.string().uuid(), year: z.number().int().optional() }).strict(),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({
            id: z.string(),
            status: z.string(),
            depositAmount: z.number().nullable(),
            waiverSigned: z.boolean(),
          }),
        },
      },
      description: "Reservation created",
    },
    ...errors,
  },
});
async function run<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof MemberBikeError)) throw error;
    if (error.code === "not_found") throw new NotFoundError(error.message);
    if (error.code === "conflict") throw new ConflictError(error.message);
    throw new ValidationError(error.message);
  }
}
export const memberBikesRouter = new OpenAPIHono();
memberBikesRouter.use("*", ...withApiKeyAndMember());
memberBikesRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { profileId } = requireMember(c);
  return c.json(await run(() => getMemberFleetStatus({ ...c.req.valid("query"), orgId, profileId })), 200);
});
memberBikesRouter.openapi(reserveRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { profileId } = requireMember(c);
  return c.json(await run(() => reserveMemberFleetBike({ ...c.req.valid("json"), orgId, profileId })), 201);
});
