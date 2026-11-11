import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getTaskById, listTasks } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveOptionalEventIdentity,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const TASK_PHASES = ["pre_event", "build_week", "burn_week", "strike"] as const;
const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const TASK_STATUSES = ["open", "completed", "cancelled"] as const;
const TASK_TEAMS = [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "entertainment",
  "logistics",
  "placement",
  "general",
  "lounge",
] as const;

const TaskSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    eventId: z.string().uuid().nullable(),
    title: z.string(),
    description: z.string().nullable(),
    phase: z.enum(TASK_PHASES),
    priority: z.enum(TASK_PRIORITIES),
    status: z.enum(TASK_STATUSES),
    team: z.enum(TASK_TEAMS),
    dueDate: z.string().nullable(),
    assigneeId: z.string().nullable(),
    completedAt: z.string().nullable(),
    dependencies: z.array(z.string()).nullable(),
    notes: z.string().nullable(),
    year: z.number().int().nullable(),
    minPeopleRequired: z.number().int().nullable(),
    isSafetyCritical: z.boolean().nullable(),
    parentTaskId: z.string().nullable(),
  })
  .openapi("Task");

const TaskListResponseSchema = paginatedResponse(TaskSchema, "TaskListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("TaskError");

const taskIdParam = z.object({ id: z.string().uuid().openapi({ description: "Task ID (uuid)" }) });

const listRoute = createRoute({
  method: "get",
  path: "/tasks",
  tags: ["Tasks"],
  summary: "List camp tasks",
  description:
    "Returns build/burn/strike tasks. Requires the tasks:read scope. Scope with `eventId` or `year` (ADR-132): an event lists its tasks; a year with no event lists that year's annual tasks; a year matching several events is 409 EVENT_REQUIRED. With neither, every task (organization-wide).",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      phase: z.enum(TASK_PHASES).optional().openapi({ description: "Filter by build phase" }),
      status: z.enum(TASK_STATUSES).optional().openapi({ description: "Filter by status" }),
      team: z.enum(TASK_TEAMS).optional().openapi({ description: "Filter by team" }),
      ...eventScopeQuery,
      ...paginationQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: TaskListResponseSchema } }, description: "List of tasks" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/tasks/{id}",
  tags: ["Tasks"],
  summary: "Get a task",
  description: "Requires the tasks:read scope.",
  security: [{ apiKey: [] }],
  request: { params: taskIdParam },
  responses: {
    200: { content: { "application/json": { schema: TaskSchema } }, description: "Task" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Task not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const tasksRouter = new OpenAPIHono();

// Org-level (ADR-086): camp tasks are camp-visible — no member token.
tasksRouter.use("*", ...withApiKey());

/** Map a `tasks` row to the `TaskSchema` response body. */
function serializeTask(row: NonNullable<Awaited<ReturnType<typeof getTaskById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    eventId: row.eventId,
    title: row.title,
    description: row.description,
    phase: row.phase,
    priority: row.priority,
    status: row.status,
    team: row.team,
    dueDate: row.dueDate,
    assigneeId: row.assigneeId,
    completedAt: row.completedAt,
    dependencies: row.dependencies,
    notes: row.notes,
    year: row.year,
    minPeopleRequired: row.minPeopleRequired,
    isSafetyCritical: row.isSafetyCritical,
    parentTaskId: row.parentTaskId,
  };
}

tasksRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "tasks:read");
    const { phase, status, team, year, eventId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    const scope = await resolveOptionalEventIdentity(orgId, { year, eventId });
    const rows = await listTasks(orgId, { phase, status, team, ...scope, limit: limit + 1, offset });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data.map(serializeTask), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

tasksRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "tasks:read");
  const { id } = c.req.valid("param");
  const task = await getTaskById(id, orgId);
  if (!task) throw new NotFoundError("Task", id);
  return c.json(serializeTask(task), 200);
});
