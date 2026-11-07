import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Six actions, every one of them a write, and all of them were at 0% coverage.
 *
 * Two things are worth enforcing here. The first is that every write carries the org —
 * these are bare id-keyed updates and deletes, so an unscoped one edits or destroys another
 * camp's task and nothing in the response distinguishes it from a successful no-op.
 *
 * The second is that the status contract is consulted before the write, not alongside it.
 * Three of these actions change status, and the contract is what enforces task dependencies
 * (a task cannot complete while something it depends on is open). If a write can land
 * without the guard having passed, the dependency graph is decorative.
 *
 * toggleTaskComplete also has two early returns that make it idempotent. They read as dead
 * code — the checkbox "should" only ever be toggled to the other state — but they are what
 * keeps a double-submit from being asserted against the contract as a self-transition.
 *
 * createTask writes into the scope the page rendered (ADR-132): the bound token is re-authorized
 * by resolveRenderedEventScope, never the event cookie. An event scope stamps that event and its
 * year; the annual scope stamps the year and no event. An event task's assignee must take part in
 * the event.
 *
 * The five id-keyed writes refuse a task whose event is archived (ADR-132). The row's event comes
 * from assertTaskWritable (covered in lib/row-event-writable.test.ts); here it is stubbed so the
 * order is what is proven: refused before the contract, the assignee check and any write.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    taskStatus: "open",
    /** Writes issued to the db, tagged by operation. */
    writes: [] as { op: "insert" | "update" | "delete"; values?: unknown; condition?: unknown }[],
    contractCalls: [] as { nextStatus: string; writesBefore: number }[],
    guardContextArgs: [] as unknown[],
    contractThrows: null as unknown,
  };
  return {
    state,
    mockRequireAdminContext: vi.fn(),
    mockResolveScope: vi.fn(),
    mockActiveParticipants: vi.fn(),
    taskEventId: null as string | null,
    mockAssertTaskWritable: vi.fn(),
    mockLoadGuardContext: vi.fn(),
    mockAssertContract: vi.fn(),
    mockInvalidate: vi.fn(),
  };
});

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({
      values: async (values: unknown) => {
        h.state.writes.push({ op: "insert", values });
      },
    }),
    update: () => ({
      set: (values: unknown) => ({
        where: async (condition: unknown) => {
          h.state.writes.push({ op: "update", values, condition });
        },
      }),
    }),
    delete: () => ({
      where: async (condition: unknown) => {
        h.state.writes.push({ op: "delete", condition });
      },
    }),
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("@/lib/row-event-writable", () => ({
  assertTaskWritable: (...args: unknown[]) => h.mockAssertTaskWritable(...args),
}));
vi.mock("@/lib/active-event-participants", () => ({ listActiveEventParticipantIds: h.mockActiveParticipants }));
vi.mock("@playa-os/portal-data/tasks/task-status-contract", () => ({
  loadTaskStatusGuardContext: h.mockLoadGuardContext,
  assertTaskStatusTransitionContract: h.mockAssertContract,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminTasks: h.mockInvalidate } }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import {
  createTask,
  deleteTask,
  toggleTaskComplete,
  updateTask,
  updateTaskAssignee,
  updateTaskStatus,
} from "./actions";

/** Every bound value in a condition tree, so scoping can be asserted. */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  return out;
}

function form(fields: Record<string, string | null>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== null) fd.set(k, v);
  return fd;
}

const TOKEN = "annual:2026";

const FULL_TASK = {
  taskId: "task-1",
  title: "Haul rebar",
  description: "from the container",
  notes: "bring gloves",
  phase: "build_week",
  priority: "high",
  status: "open",
  team: "infrastructure",
  estimatedHours: "3.5",
  dueDate: "2026-08-20",
  assigneeId: "member-1",
};

describe("admin tasks actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.writes.length = 0;
    h.state.contractCalls.length = 0;
    h.state.guardContextArgs.length = 0;
    h.state.taskStatus = "open";
    h.state.contractThrows = null;
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.mockActiveParticipants.mockResolvedValue(new Set());
    h.taskEventId = null;
    // The task's event is writable unless a test archives it; it resolves to the task's event.
    h.mockAssertTaskWritable.mockReset();
    h.mockAssertTaskWritable.mockImplementation(async () => h.taskEventId);
    h.mockLoadGuardContext.mockImplementation(async (...args: unknown[]) => {
      h.state.guardContextArgs.push(args);
      return { task: { id: "task-1", status: h.state.taskStatus } };
    });
    h.mockAssertContract.mockImplementation((_ctx: unknown, nextStatus: string) => {
      h.state.contractCalls.push({ nextStatus, writesBefore: h.state.writes.length });
      if (h.state.contractThrows) throw h.state.contractThrows;
    });
  });

  describe("createTask", () => {
    it("requires an admin", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await createTask(TOKEN, form(FULL_TASK));

      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
    });

    it("stamps the task with the caller's org", async () => {
      await createTask(TOKEN, form(FULL_TASK));

      expect(h.state.writes[0]?.values).toMatchObject({ orgId: "org-1", title: "Haul rebar" });
    });

    it("files an annual-scope task under the rendered year with no event", async () => {
      await createTask(TOKEN, form(FULL_TASK));

      expect(h.mockResolveScope).toHaveBeenCalledWith(
        { orgId: "org-1", profileId: "admin-1", role: "admin" },
        TOKEN,
        "manage",
      );
      expect(h.state.writes[0]?.values).toMatchObject({ year: 2026, eventId: null });
    });

    it("files the task under the rendered event, whatever the cookie says now", async () => {
      // The token is what the page rendered; the action never rereads the selected event.
      h.mockResolveScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2026 });
      h.mockActiveParticipants.mockResolvedValue(new Set(["member-1"]));

      await createTask("event-a", form(FULL_TASK));

      expect(h.mockResolveScope).toHaveBeenCalledWith(expect.anything(), "event-a", "manage");
      expect(h.state.writes[0]?.values).toMatchObject({ year: 2026, eventId: "event-a", assigneeId: "member-1" });
    });

    it("re-authorizes a delegated admin admitted by requireAdminContext as an organizer", async () => {
      h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "member" });
      h.mockResolveScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2026 });
      h.mockActiveParticipants.mockResolvedValue(new Set(["member-1"]));

      const result = await createTask("event-a", form(FULL_TASK));

      expect(result.success).toBe(true);
      expect(h.mockResolveScope).toHaveBeenCalledWith(
        { orgId: "org-1", profileId: "admin-1", role: "admin" },
        "event-a",
        "manage",
      );
    });

    it("denies a plain member at the gate, before resolving the scope or writing", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await createTask("event-a", form(FULL_TASK));

      expect(result.success).toBe(false);
      expect(h.mockResolveScope).not.toHaveBeenCalled();
      expect(h.state.writes).toHaveLength(0);
    });

    it("refuses an event task assigned to someone outside the event", async () => {
      h.mockResolveScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2026 });

      const result = await createTask("event-a", form(FULL_TASK));

      expect(h.mockActiveParticipants).toHaveBeenCalledWith("org-1", "event-a", ["member-1"]);
      expect(result).toMatchObject({ success: false, error: "The assignee does not take part in this task's event" });
      expect(h.state.writes).toHaveLength(0);
    });

    it("rejects create when the rendered scope is no longer valid", async () => {
      h.mockResolveScope.mockRejectedValue(new Error("Event scope is no longer current"));

      const result = await createTask(TOKEN, form(FULL_TASK));

      expect(result).toMatchObject({ success: false, error: "Event scope is no longer current" });
      expect(h.state.writes).toHaveLength(0);
    });

    it.each([
      ["an empty value", "", null],
      ["a non-numeric value", "about three", null],
      ["a decimal", "3.5", "3.5"],
    ])("normalises estimated hours from %s", async (_label, input, expected) => {
      // The column is numeric; "about three" would otherwise reach it as NaN.
      await createTask(TOKEN, form({ ...FULL_TASK, estimatedHours: input }));

      expect(h.state.writes[0]?.values).toMatchObject({ estimatedDurationHours: expected });
    });

    it("stores an omitted estimate as null", async () => {
      await createTask(TOKEN, form({ ...FULL_TASK, estimatedHours: null }));

      expect(h.state.writes[0]?.values).toMatchObject({ estimatedDurationHours: null });
    });

    it.each(["description", "dueDate", "assigneeId"])("stores an empty %s as null", async (field) => {
      await createTask(TOKEN, form({ ...FULL_TASK, [field]: "" }));

      const values = h.state.writes[0]?.values as Record<string, unknown>;
      const column = field === "assigneeId" ? "assigneeId" : field;
      expect(values[column]).toBeNull();
    });
  });

  describe("updateTaskStatus", () => {
    it("scopes the update to the org", async () => {
      await updateTaskStatus(form({ taskId: "task-1", status: "completed" }));

      const update = h.state.writes.find((w) => w.op === "update");
      // Unscoped, this sets a status on another camp's task.
      expect(boundValues(update?.condition)).toEqual(expect.arrayContaining(["task-1", "org-1"]));
    });

    it("loads the guard context scoped to the org", async () => {
      await updateTaskStatus(form({ taskId: "task-1", status: "completed" }));

      expect(h.state.guardContextArgs[0]).toEqual(["task-1", "org-1"]);
    });

    it("checks the contract before writing, not after", async () => {
      await updateTaskStatus(form({ taskId: "task-1", status: "completed" }));

      // A guard that runs after the write cannot prevent anything.
      expect(h.state.contractCalls).toHaveLength(1);
      expect(h.state.contractCalls[0]).toMatchObject({ nextStatus: "completed", writesBefore: 0 });
    });

    it("does not write when the contract rejects the transition", async () => {
      h.state.contractThrows = new Error("Task has unmet dependencies");

      const result = await updateTaskStatus(form({ taskId: "task-1", status: "completed" }));

      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
    });

    it("calls the contract with just the next status", async () => {
      await updateTaskStatus(form({ taskId: "task-1", status: "completed" }));

      expect(h.mockAssertContract).toHaveBeenCalledWith(expect.anything(), "completed");
    });
  });

  describe("updateTaskAssignee", () => {
    it("scopes the update to the org", async () => {
      await updateTaskAssignee(form({ taskId: "task-1", assigneeId: "member-2" }));

      const update = h.state.writes.find((w) => w.op === "update");
      expect(boundValues(update?.condition)).toEqual(expect.arrayContaining(["task-1", "org-1"]));
      expect(update?.values).toMatchObject({ assigneeId: "member-2" });
    });

    it("refuses to assign an event task to someone outside its event", async () => {
      h.taskEventId = "event-a";

      const result = await updateTaskAssignee(form({ taskId: "task-1", assigneeId: "member-2" }));

      expect(h.mockActiveParticipants).toHaveBeenCalledWith("org-1", "event-a", ["member-2"]);
      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
    });

    it("treats an empty assignee as unassigning rather than as a literal empty id", async () => {
      await updateTaskAssignee(form({ taskId: "task-1", assigneeId: "" }));

      expect(h.state.writes[0]?.values).toMatchObject({ assigneeId: null });
    });
  });

  describe("deleteTask", () => {
    it("requires an admin", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await deleteTask(form({ taskId: "task-1" }));

      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
    });

    it("scopes the delete to the org", async () => {
      await deleteTask(form({ taskId: "task-1" }));

      const del = h.state.writes.find((w) => w.op === "delete");
      // An unscoped delete destroys another camp's task and is unrecoverable.
      expect(boundValues(del?.condition)).toEqual(expect.arrayContaining(["task-1", "org-1"]));
    });
  });

  describe("updateTask", () => {
    it("scopes the update to the org and writes the edited fields", async () => {
      await updateTask(form(FULL_TASK));

      const update = h.state.writes.find((w) => w.op === "update");
      expect(boundValues(update?.condition)).toEqual(expect.arrayContaining(["task-1", "org-1"]));
      expect(update?.values).toMatchObject({
        title: "Haul rebar",
        notes: "bring gloves",
        status: "open",
        estimatedDurationHours: "3.5",
      });
    });

    it("refuses an edit that assigns an event task to someone outside its event", async () => {
      h.taskEventId = "event-a";

      const result = await updateTask(form(FULL_TASK));

      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
    });

    it("checks the contract before writing", async () => {
      await updateTask(form({ ...FULL_TASK, status: "completed" }));

      expect(h.state.contractCalls[0]).toMatchObject({ nextStatus: "completed", writesBefore: 0 });
    });

    it("does not write any field when the contract rejects the status change", async () => {
      // The status travels with the rest of the edit, so a rejected transition has to
      // discard the whole update rather than saving the other fields.
      h.state.contractThrows = new Error("Task has unmet dependencies");

      const result = await updateTask(form({ ...FULL_TASK, status: "completed", title: "Renamed" }));

      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
    });
  });

  describe("toggleTaskComplete", () => {
    it("completes an open task", async () => {
      h.state.taskStatus = "open";

      await toggleTaskComplete(form({ taskId: "task-1", completed: "true" }));

      expect(h.state.contractCalls[0]).toMatchObject({ nextStatus: "completed", writesBefore: 0 });
      expect(h.state.writes[0]?.values).toMatchObject({ status: "completed" });
    });

    it("reopens a completed task", async () => {
      h.state.taskStatus = "completed";

      await toggleTaskComplete(form({ taskId: "task-1", completed: "false" }));

      expect(h.state.contractCalls[0]).toMatchObject({ nextStatus: "open" });
      expect(h.state.writes[0]?.values).toMatchObject({ status: "open" });
    });

    it("does nothing when completing an already-completed task", async () => {
      // A double-submit must not be put to the contract as a self-transition.
      h.state.taskStatus = "completed";

      const result = await toggleTaskComplete(form({ taskId: "task-1", completed: "true" }));

      expect(result.success).toBe(true);
      expect(h.state.writes).toHaveLength(0);
      expect(h.mockAssertContract).not.toHaveBeenCalled();
    });

    it("does nothing when reopening a task that is not complete", async () => {
      h.state.taskStatus = "open";

      const result = await toggleTaskComplete(form({ taskId: "task-1", completed: "false" }));

      expect(result.success).toBe(true);
      expect(h.state.writes).toHaveLength(0);
      expect(h.mockAssertContract).not.toHaveBeenCalled();
    });

    it('treats any value other than "true" as reopening', async () => {
      h.state.taskStatus = "completed";

      await toggleTaskComplete(form({ taskId: "task-1", completed: "no" }));

      expect(h.state.writes[0]?.values).toMatchObject({ status: "open" });
    });

    it("scopes the update to the org", async () => {
      h.state.taskStatus = "open";

      await toggleTaskComplete(form({ taskId: "task-1", completed: "true" }));

      expect(boundValues(h.state.writes[0]?.condition)).toEqual(expect.arrayContaining(["task-1", "org-1"]));
    });

    it("does not write when the contract rejects completing the task", async () => {
      h.state.taskStatus = "open";
      h.state.contractThrows = new Error("Task has unmet dependencies");

      const result = await toggleTaskComplete(form({ taskId: "task-1", completed: "true" }));

      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
    });
  });

  describe("a task in an archived event (ADR-132 read-only)", () => {
    const ARCHIVED = new EventReadOnlyError();
    const cases: [string, () => Promise<{ success: boolean; error?: string }>][] = [
      ["updateTaskStatus", () => updateTaskStatus(form({ taskId: "task-1", status: "completed" }))],
      ["updateTaskAssignee", () => updateTaskAssignee(form({ taskId: "task-1", assigneeId: "member-2" }))],
      ["updateTask", () => updateTask(form(FULL_TASK))],
      ["deleteTask", () => deleteTask(form({ taskId: "task-1" }))],
      ["toggleTaskComplete", () => toggleTaskComplete(form({ taskId: "task-1", completed: "true" }))],
    ];

    it.each(cases)("%s refuses before the contract, the assignee check or any write", async (_name, run) => {
      h.mockAssertTaskWritable.mockRejectedValue(ARCHIVED);

      const result = await run();

      expect(result).toEqual({ success: false, error: EventReadOnlyError.MESSAGE });
      expect(h.mockAssertTaskWritable).toHaveBeenCalledWith("org-1", "task-1");
      expect(h.state.writes).toHaveLength(0);
      expect(h.mockLoadGuardContext).not.toHaveBeenCalled();
      expect(h.mockActiveParticipants).not.toHaveBeenCalled();
      expect(h.mockInvalidate).not.toHaveBeenCalled();
    });

    it.each(cases)("%s still writes an annual task", async (_name, run) => {
      h.taskEventId = null;

      const result = await run();

      expect(result.success).toBe(true);
      expect(h.mockAssertTaskWritable).toHaveBeenCalledWith("org-1", "task-1");
      expect(h.state.writes).toHaveLength(1);
    });

    it.each(cases)("%s still writes a published event's task", async (_name, run) => {
      h.taskEventId = "event-a";
      h.mockActiveParticipants.mockResolvedValue(new Set(["member-1", "member-2"]));

      const result = await run();

      expect(result.success).toBe(true);
      expect(h.state.writes).toHaveLength(1);
    });
  });
});
