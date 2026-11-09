import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { applyAdminShelterOperation } from "@playa-os/portal-data/shelters/admin-operations";
import { OwnerShelterError } from "@playa-os/portal-data/shelters/owner";

import { ApiError } from "../../lib/errors";
import {
  eventReadOnlyOrForbidden403,
  eventRequiredOrConflict409,
  eventScopeBody,
  rejectInvalidScopeParams,
  resolveOptionalEventIdentity,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";
import { OwnerShelterCreateSchema, OwnerShelterPatchSchema } from "./shelter-self";

const id = z.string().uuid();
// Every operation takes the ADR-132 scope; without one only annual shelters are reachable.
const scope = eventScopeBody;
export const AdminShelterOperationSchema = z
  .discriminatedUnion("action", [
    z.object({ ...scope, action: z.literal("approve"), assignmentId: id }).strict(),
    z.object({ ...scope, action: z.literal("remove"), assignmentId: id }).strict(),
    z
      .object({
        ...scope,
        action: z.literal("status"),
        assignmentId: id,
        status: z.enum(["pending", "confirmed", "invited", "declined"]),
      })
      .strict(),
    z
      .object({
        ...scope,
        action: z.literal("assign"),
        shelterId: id,
        userId: id,
        forceOverCapacity: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        ...scope,
        action: z.literal("move"),
        shelterId: id,
        userId: id,
        forceOverCapacity: z.boolean().optional(),
      })
      .strict(),
    z.object({ ...scope, action: z.literal("transfer"), shelterId: id, newOwnerUserId: id }).strict(),
    z.object({ ...scope, action: z.literal("create"), ownerUserId: id, data: OwnerShelterCreateSchema }).strict(),
    z.object({ ...scope, action: z.literal("update"), shelterId: id, data: OwnerShelterPatchSchema }).strict(),
    z
      .object({
        ...scope,
        action: z.literal("placement"),
        shelterId: id,
        mapX: z.number().int().nullable(),
        mapY: z.number().int().nullable(),
      })
      .strict(),
    z.object({ ...scope, action: z.literal("delete"), shelterId: id }).strict(),
  ])
  .openapi("AdminShelterOperation");
const result = z
  .object({ success: z.literal(true), shelterId: id.optional(), feesRecalculated: z.boolean().optional() })
  .openapi("AdminShelterOperationResult");
const error = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "post",
  path: "/admin/shelters/operations",
  tags: ["Shelters"],
  security: [{ apiKey: [], memberToken: [] }],
  summary: "Manage shelter assignments, ownership, fees and placement as an administrator",
  description:
    "Send `eventId` (or a year that resolves to an event) to act on an event's shelters (ADR-132); without a scope only annual shelters are reachable, except `create`, which resolves the configured active camp year like any year-only request (400 when none is configured). Members placed in or handed an event shelter must be confirmed, attending participants of the published event. An archived event is read-only: 403 EVENT_READ_ONLY (ADR-128).",
  request: { body: { required: true, content: { "application/json": { schema: AdminShelterOperationSchema } } } },
  responses: {
    200: { description: "Operation complete", content: { "application/json": { schema: result } } },
    400: { description: "Invalid operation", content: { "application/json": { schema: error } } },
    401: { description: "Unauthorized", content: { "application/json": { schema: error } } },
    403: eventReadOnlyOrForbidden403(error, "Forbidden"),
    404: { description: "Event or record not found", content: { "application/json": { schema: error } } },
    409: eventRequiredOrConflict409(error, "Conflict"),
    429: rateLimit429(error),
  },
});
/**
 * A create always lands in one scope, so it resolves like the member create: a legacy `data.year`
 * counts as the year, and with no scope at all the configured active camp year (never the clock)
 * is resolved to its event, or 400 when none is configured. Id-keyed actions without a scope stay
 * on annual shelters. Every action resolves with write access, so an archived event is 403
 * EVENT_READ_ONLY (ADR-128). That covers the id-keyed rows too: `applyAdminShelterOperation` reaches
 * only shelters whose `event_id` is the resolved event (or null without one).
 */
async function adminOperationScope(
  orgId: string,
  operation: z.infer<typeof AdminShelterOperationSchema>,
): Promise<{ eventId?: string; year?: number }> {
  if (operation.action !== "create") {
    return resolveOptionalEventIdentity(
      orgId,
      { year: operation.year, eventId: operation.eventId },
      { access: "write" },
    );
  }
  const scope = await resolveYearedEventScope(
    orgId,
    { year: operation.year ?? operation.data.year, eventId: operation.eventId },
    { access: "write" },
  );
  return scope.kind === "event" ? { eventId: scope.event.id, year: scope.year } : { year: scope.year };
}
export const sheltersAdminOperationsRouter = new OpenAPIHono();
sheltersAdminOperationsRouter.use("*", ...withApiKeyAndMember());
sheltersAdminOperationsRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    requireAdminMember(c);
    const operation = c.req.valid("json");
    const scope = await adminOperationScope(orgId, operation);
    try {
      return c.json(await applyAdminShelterOperation(orgId, operation, scope), 200);
    } catch (error) {
      if (error instanceof OwnerShelterError) {
        const statuses = { validation: 400, forbidden: 403, not_found: 404, conflict: 409 };
        const codes = {
          validation: "VALIDATION",
          forbidden: "FORBIDDEN",
          not_found: "NOT_FOUND",
          conflict: "CONFLICT",
        } as const;
        throw new ApiError(error.message, codes[error.code], statuses[error.code]);
      }
      throw error;
    }
  },
  rejectInvalidScopeParams,
);
