import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { runShiftAdminOperation } from "@playa-os/portal-data/shifts/admin-operations";
import type { ShiftScope } from "@playa-os/portal-data/shifts/scope";

import { ValidationError } from "../../lib/errors";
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
import { assertShiftEventWritable, assertSignupEventWritable } from "./shared/shift-event-writable";
import { toShiftApiError } from "./shared/shift-operation-error";

const SIGNUP_ROLES = [
  "lead",
  "grill_master",
  "batter_maker",
  "fluffer",
  "volunteer",
  "water",
  "pump_trucks",
  "placement",
  "power_hookup",
  "burn_barrel",
  "compost_recycling",
] as const;
const id = z.string().uuid();
const date = z.string().date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/);
const typeFields = {
  name: z.string().trim().min(1),
  description: z.string().optional(),
  durationHours: z.number().positive(),
};
const shiftFields = { shiftTypeId: id, startTime: time, endTime: time, maxSlots: z.number().int().positive() };
const Body = z
  .discriminatedUnion("action", [
    z.object({ action: z.literal("create_type"), ...typeFields }).strict(),
    z
      .object({
        action: z.literal("update_type"),
        id,
        name: typeFields.name.optional(),
        description: typeFields.description,
        durationHours: typeFields.durationHours.optional(),
      })
      .strict(),
    z.object({ action: z.literal("delete_type"), id }).strict(),
    z
      .object({
        action: z.literal("create_shift"),
        ...shiftFields,
        shiftDate: date,
        notes: z.string().optional(),
        ...eventScopeBody,
      })
      .strict(),
    z
      .object({
        action: z.literal("bulk_create"),
        ...shiftFields,
        dates: z.array(date).min(1).max(500),
        ...eventScopeBody,
      })
      .strict(),
    z
      .object({
        action: z.literal("update_shift"),
        id,
        startTime: time.optional(),
        endTime: time.optional(),
        maxSlots: shiftFields.maxSlots.optional(),
        notes: z.string().optional(),
      })
      .strict(),
    z.object({ action: z.literal("delete_shift"), id }).strict(),
    z.object({ action: z.literal("clear_day"), date, ...eventScopeBody }).strict(),
    z.object({ action: z.literal("copy_day"), sourceDate: date, targetDate: date, ...eventScopeBody }).strict(),
    z.object({ action: z.literal("remove_signup"), id }).strict(),
    z.object({ action: z.literal("signup_role"), id, role: z.enum(SIGNUP_ROLES) }).strict(),
  ])
  .refine((value) => !["update_type", "update_shift"].includes(value.action) || Object.keys(value).length > 2, {
    message: "No fields to update",
  })
  .openapi("ShiftAdminOperation");
const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errorResponse = { description: "Operation rejected", content: { "application/json": { schema: ErrorSchema } } };
const route = createRoute({
  method: "post",
  path: "/admin/shifts/operations",
  tags: ["Shifts"],
  summary: "Update the camp shift planner",
  description:
    "`create_shift`, `bulk_create`, `clear_day` and `copy_day` are event-scoped (ADR-132): send `eventId`, or a " +
    "legacy `year`. With neither, the year comes from the operation's own dates (`shiftDate`, `dates`, `date` or " +
    "`targetDate`; `bulk_create` dates must share one year), never the server clock, and then resolves like a " +
    "year-only request. An event-scoped write tags new shifts with the event, rejects a date outside the event's " +
    "dates (main dates plus phases; an undated event: its camp year), and clears or copies only that event's " +
    "shifts; the annual path touches only untagged shifts. A year that " +
    "matches several events is 409 EVENT_REQUIRED. Id-keyed actions are scoped by the row itself. A write to an " +
    "archived event (the target scope, or the shift or signup's own event) is 403 EVENT_READ_ONLY; `copy_day` may " +
    "still copy from an archived source day.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: Body } } } },
  responses: {
    200: {
      description: "Applied atomically",
      content: {
        "application/json": {
          schema: z.object({
            id: z.string().optional(),
            createdCount: z.number().optional(),
            deletedCount: z.number().optional(),
            copiedCount: z.number().optional(),
            skippedCount: z.number().optional(),
          }),
        },
      },
    },
    400: errorResponse,
    401: errorResponse,
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Admin required"),
    404: errorResponse,
    409: {
      description: "Conflict, or EVENT_REQUIRED when the year matches more than one event (resend with eventId)",
      content: { "application/json": { schema: z.union([ErrorSchema, EventRequiredErrorSchema]) } },
    },
    429: rateLimit429(ErrorSchema),
  },
});
type Operation = z.infer<typeof Body>;
type ScopedOperation = Extract<Operation, { action: "create_shift" | "bulk_create" | "clear_day" | "copy_day" }>;

const isScoped = (operation: Operation): operation is ScopedOperation =>
  ["create_shift", "bulk_create", "clear_day", "copy_day"].includes(operation.action);

/** The dates a scoped operation writes or clears; their year is the legacy scope when none is sent. */
function operationDates(operation: ScopedOperation): string[] {
  if (operation.action === "create_shift") return [operation.shiftDate];
  if (operation.action === "bulk_create") return operation.dates;
  if (operation.action === "clear_day") return [operation.date];
  return [operation.targetDate];
}

/** The year implied by the operation's dates: data, never the server clock (ADR-128, ADR-132). */
function yearFromDates(operation: ScopedOperation): number {
  const years = [...new Set(operationDates(operation).map((value) => Number(value.slice(0, 4))))];
  if (years.length > 1)
    throw new ValidationError("Dates span more than one year; send eventId or year, or split the request", {
      dates: "Must share one year",
    });
  return years[0];
}

/**
 * Resolve a scoped operation's target scope for a write: an archived event is 403 EVENT_READ_ONLY.
 * `copy_day`'s source day is resolved by the domain in read mode, so an archived day can be copied.
 * Call only after authorization.
 */
async function operationScope(orgId: string, operation: ScopedOperation): Promise<ShiftScope> {
  const year = operation.year ?? (operation.eventId ? undefined : yearFromDates(operation));
  const scope = await resolveYearedEventScope(orgId, { year, eventId: operation.eventId }, { access: "write" });
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}

/** Refuse an id-keyed action on an archived event's shift or signup. Shift types are org-level. */
async function assertIdActionWritable(orgId: string, operation: Exclude<Operation, ScopedOperation>): Promise<void> {
  if (operation.action === "update_shift" || operation.action === "delete_shift")
    await assertShiftEventWritable(orgId, operation.id);
  if (operation.action === "remove_signup" || operation.action === "signup_role")
    await assertSignupEventWritable(orgId, operation.id);
}

async function runOperation(orgId: string, operation: Operation) {
  if (!isScoped(operation)) {
    await assertIdActionWritable(orgId, operation);
    return runShiftAdminOperation(orgId, operation);
  }
  const scope = await operationScope(orgId, operation);
  const { year: _year, eventId: _eventId, ...domainOperation } = operation;
  return runShiftAdminOperation(orgId, domainOperation, scope);
}

export const shiftOperationsRouter = new OpenAPIHono();
shiftOperationsRouter.use("*", ...withApiKeyAndMember());
shiftOperationsRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:write");
    requireAdminMember(c);
    try {
      return c.json(await runOperation(orgId, c.req.valid("json")), 200);
    } catch (error) {
      throw toShiftApiError(error);
    }
  },
  rejectInvalidScopeParams,
);
