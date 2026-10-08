import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  bookPublicInterview,
  cancelPublicInterview,
  getPublicBooking,
  getPublicBookingSlots,
  PublicBookingError,
  publicBookingInputSchema,
} from "@playa-os/portal-data/scheduling/public-booking";

import { ApiError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const params = z.object({ token: z.string().uuid() });
const common = { tags: ["Scheduling"], security: [{ apiKey: [] }] };
const errors = {
  400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid input" },
  401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: errorSchema } }, description: "Invalid capability" },
  409: { content: { "application/json": { schema: errorSchema } }, description: "Booking conflict" },
  429: rateLimit429(errorSchema),
  503: { content: { "application/json": { schema: errorSchema } }, description: "Unavailable" },
};
async function operation<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PublicBookingError)
      throw new ApiError(
        error.message,
        error.status === 404 ? "NOT_FOUND" : error.status === 409 ? "CONFLICT" : "VALIDATION",
        error.status,
      );
    throw error;
  }
}
export const publicBookingRouter = new OpenAPIHono();
publicBookingRouter.use("*", ...withApiKey());
publicBookingRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/public/booking/{token}",
    request: { params },
    responses: {
      ...errors,
      200: {
        description: "Capability-bound booking details",
        content: {
          "application/json": {
            schema: z.object({
              title: z.string(),
              description: z.string().nullable(),
              durationMinutes: z.number(),
              candidateName: z.string(),
              candidateEmail: z.string(),
              booking: z
                .object({ id: z.string(), startsAt: z.string(), endsAt: z.string(), timezone: z.string() })
                .nullable(),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:read");
    return c.json(await operation(() => getPublicBooking(c.req.valid("param").token, orgId)), 200);
  },
);
publicBookingRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/public/booking/{token}/slots",
    request: { params },
    responses: {
      ...errors,
      200: {
        description: "Available slots",
        content: {
          "application/json": {
            schema: z.object({
              slots: z.array(z.object({ start: z.string(), end: z.string(), interviewerId: z.string() })),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:read");
    return c.json(await operation(() => getPublicBookingSlots(c.req.valid("param").token, orgId)), 200);
  },
);
publicBookingRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/public/booking/{token}/book",
    request: {
      params,
      body: { required: true, content: { "application/json": { schema: publicBookingInputSchema } } },
    },
    responses: {
      ...errors,
      200: {
        description: "Confirmed",
        content: {
          "application/json": {
            schema: z.object({
              booking: z.object({
                id: z.string(),
                startsAt: z.string(),
                endsAt: z.string(),
                meetLink: z.string().nullable(),
              }),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:write");
    return c.json(
      await operation(() => bookPublicInterview(c.req.valid("param").token, c.req.valid("json"), orgId)),
      200,
    );
  },
);
publicBookingRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/public/booking/{token}/cancel",
    request: {
      params,
      body: {
        required: true,
        content: { "application/json": { schema: z.object({ bookingId: z.string().uuid() }).strict() } },
      },
    },
    responses: {
      ...errors,
      200: {
        description: "Cancelled",
        content: { "application/json": { schema: z.object({ cancelled: z.literal(true) }) } },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:write");
    return c.json(
      await operation(() => cancelPublicInterview(c.req.valid("param").token, c.req.valid("json").bookingId, orgId)),
      200,
    );
  },
);
