import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getSchedulingSettings,
  runSchedulingOperation,
  schedulingOperationSchema,
} from "@playa-os/portal-data/scheduling/admin-settings";
import { SettingsError } from "@playa-os/portal-data/settings/admin";

import { ConflictError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const availability = z.object({
  id: z.string(),
  dayOfWeek: z.number(),
  startTime: z.string(),
  endTime: z.string(),
  timezone: z.string(),
});
const override = z.object({
  id: z.string(),
  overrideDate: z.string(),
  overrideType: z.string(),
  startTime: z.string().nullable(),
  endTime: z.string().nullable(),
  reason: z.string().nullable(),
});
const result = z
  .object({
    token: z.string().optional(),
    interviewerId: z.string().optional(),
    availability: availability.optional(),
    override: override.optional(),
    success: z.boolean().optional(),
  })
  .openapi("SchedulingAdminResult");
const snapshot = z
  .object({
    bookingLinks: z.array(z.object({ id: z.string(), title: z.string() })),
    googleConnected: z.boolean(),
    interviewer: z
      .object({ id: z.string(), schedulingType: z.string().nullable(), externalSchedulingUrl: z.string().nullable() })
      .nullable(),
    availability: z.array(availability),
    overrides: z.array(override),
    bookings: z.array(
      z.object({
        id: z.string(),
        candidateName: z.string(),
        candidateEmail: z.string(),
        startsAt: z.string(),
        endsAt: z.string(),
        applicationId: z.string(),
      }),
    ),
  })
  .openapi("SchedulingAdminSettings");
const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const errors = { 400: rejected, 401: rejected, 403: rejected, 404: rejected, 409: rejected, 429: rateLimit429(error) };
const get = createRoute({
  method: "get",
  path: "/admin/scheduling/settings",
  tags: ["Scheduling"],
  summary: "Read your interviewer setup and upcoming bookings",
  security: [{ apiKey: [], memberToken: [] }],
  responses: { 200: { description: "Settings", content: { "application/json": { schema: snapshot } } }, ...errors },
});
const post = createRoute({
  method: "post",
  path: "/admin/scheduling/settings",
  tags: ["Scheduling"],
  summary: "Manage your interviewer availability, method, and calendar subscription",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: schedulingOperationSchema } } } },
  responses: { 200: { description: "Saved", content: { "application/json": { schema: result } } }, ...errors },
});
function reject(error: unknown): never {
  if (error instanceof SettingsError) {
    if (error.code === "not_found") throw new NotFoundError(error.message);
    throw new ConflictError(error.message);
  }
  throw error;
}
export const schedulingAdminRouter = new OpenAPIHono();
schedulingAdminRouter.use("*", ...withApiKeyAndMember());
schedulingAdminRouter.openapi(get, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const actor = requireAdminMember(c);
  try {
    return c.json(await getSchedulingSettings(orgId, actor.profileId), 200);
  } catch (error) {
    return reject(error);
  }
});
schedulingAdminRouter.openapi(post, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  const actor = requireAdminMember(c);
  try {
    return c.json(await runSchedulingOperation(orgId, actor.profileId, c.req.valid("json")), 200);
  } catch (error) {
    return reject(error);
  }
});
