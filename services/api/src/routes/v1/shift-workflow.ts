import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { runShiftAdminWorkflow } from "@playa-os/portal-data/shifts/admin-workflow";

import {
  EventRequiredErrorSchema,
  eventReadOnlyOrForbidden403,
  eventScopeBody,
  rejectInvalidScopeParams,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";
import { assertShiftEventWritable } from "./shared/shift-event-writable";
import { toShiftApiError } from "./shared/shift-operation-error";

const id = z.string().uuid();
const Body = z
  .discriminatedUnion("action", [
    z
      .object({ action: z.literal("assign_member"), shiftId: id, memberId: id, forceAssign: z.boolean().optional() })
      .strict(),
    z
      .object({ action: z.literal("assign_shelter"), shiftId: id, shelterId: id, forceAssign: z.boolean().optional() })
      .strict(),
    z.object({ action: z.literal("publish"), ...eventScopeBody }).strict(),
  ])
  .openapi("ShiftAdminWorkflow");
const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errorResponse = { description: "Operation rejected", content: { "application/json": { schema: ErrorSchema } } };
const route = createRoute({
  method: "post",
  path: "/admin/shifts/workflow",
  tags: ["Shifts"],
  summary: "Assign members or publish shift notifications",
  description:
    "`publish` is event-scoped (ADR-132): send `eventId`, or a legacy `year`; with neither it uses the configured " +
    "active camp year (400 when none is configured), never the server clock. It publishes and notifies only that " +
    "event's shifts, or on the annual path only the year's untagged shifts. A year that matches several events is " +
    "409 EVENT_REQUIRED. `assign_member` and `assign_shelter` follow the shift's own event: on an event-tagged shift " +
    "the member's event participation dates apply, a shelter's non-participants are skipped, and a single " +
    "non-participant is 403 NOT_PARTICIPANT. Publishing or assigning on an archived event is 403 EVENT_READ_ONLY.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: Body } } } },
  responses: {
    200: {
      description: "Applied",
      content: {
        "application/json": {
          schema: z.object({
            assignedCount: z.number().optional(),
            skippedCount: z.number().optional(),
            notificationsSent: z.number().optional(),
            notificationsFailed: z.number().optional(),
            totalMembers: z.number().optional(),
          }),
        },
      },
    },
    400: errorResponse,
    401: errorResponse,
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Admin required, or NOT_PARTICIPANT for a non-participant member"),
    404: errorResponse,
    409: {
      description: "Conflict, or EVENT_REQUIRED when the year matches more than one event (resend with eventId)",
      content: { "application/json": { schema: z.union([ErrorSchema, EventRequiredErrorSchema]) } },
    },
    429: rateLimit429(ErrorSchema),
  },
});
type Workflow = z.infer<typeof Body>;

async function runWorkflow(orgId: string, actorProfileId: string, operation: Workflow) {
  if (operation.action !== "publish") {
    // Assignment follows the shift's own event; an archived one is read-only (ADR-128/132).
    await assertShiftEventWritable(orgId, operation.shiftId);
    return runShiftAdminWorkflow(orgId, actorProfileId, operation);
  }
  const resolved = await resolveYearedEventScope(
    orgId,
    { year: operation.year, eventId: operation.eventId },
    { access: "write" },
  );
  const scope =
    resolved.kind === "event" ? { year: resolved.year, eventId: resolved.event.id } : { year: resolved.year };
  return runShiftAdminWorkflow(orgId, actorProfileId, { action: "publish", scope });
}

export const shiftWorkflowRouter = new OpenAPIHono();
shiftWorkflowRouter.use("*", ...withApiKeyAndMember());
shiftWorkflowRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:write");
    const actor = requireAdminMember(c);
    try {
      return c.json(await runWorkflow(orgId, actor.profileId, c.req.valid("json")), 200);
    } catch (error) {
      throw toShiftApiError(error);
    }
  },
  rejectInvalidScopeParams,
);
