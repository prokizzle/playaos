"use server";

import { dbAdmin } from "@playa-os/db/client";
import { tasks } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  assertTaskStatusTransitionContract,
  loadTaskStatusGuardContext,
} from "@playa-os/portal-data/tasks/task-status-contract";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import { listActiveEventParticipantIds } from "@/lib/active-event-participants";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

function parseEstimatedHours(value: FormDataEntryValue | null) {
  if (value == null || value === "") return null;
  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? String(parsed) : null;
}

/**
 * An event task's assignee must take part in that event: `tasks` keys its assignee to
 * `event_participations`, so anyone else would fail the foreign key. Annual tasks have no such rule.
 */
async function assertAssigneeInEvent(orgId: string, eventId: string | null, assigneeId: string | null) {
  if (!eventId || !assigneeId) return;
  const active = await listActiveEventParticipantIds(orgId, eventId, [assigneeId]);
  if (!active.has(assigneeId)) throw new ValidationError("The assignee does not take part in this task's event");
}

/** The event an existing task belongs to (null for an annual task), scoped to the org. */
async function loadTaskEventId(orgId: string, taskId: string): Promise<string | null> {
  const [task] = await dbAdmin
    .select({ eventId: tasks.eventId })
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)))
    .limit(1);
  return task?.eventId ?? null;
}

/**
 * Create a task in the scope the page rendered (ADR-132). The page binds `scopeToken`; it is
 * re-authorized here, never read from the event cookie, so a tab that switched events since render
 * still writes to the event its form showed.
 */
export async function createTask(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();
      // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
      );
      const eventId = scope.kind === "event" ? scope.event.id : null;
      const assigneeId = (formData.get("assigneeId") as string) || null;
      await assertAssigneeInEvent(orgId, eventId, assigneeId);

      await dbAdmin.insert(tasks).values({
        title: formData.get("title") as string,
        description: (formData.get("description") as string) || null,
        phase: formData.get("phase") as "pre_event" | "build_week" | "burn_week" | "strike",
        priority: formData.get("priority") as "low" | "medium" | "high" | "urgent",
        team: formData.get("team") as
          | "infrastructure"
          | "kitchen"
          | "power"
          | "water"
          | "entertainment"
          | "logistics"
          | "placement"
          | "general"
          | "lounge",
        estimatedDurationHours: parseEstimatedHours(formData.get("estimatedHours")),
        dueDate: (formData.get("dueDate") as string) || null,
        assigneeId,
        year: scope.year,
        eventId,
        orgId,
      });
      invalidate.adminTasks();
    },
    { action: "createTask" },
  );
}

export async function updateTaskStatus(formData: FormData) {
  const taskId = formData.get("taskId") as string;
  const nextStatus = formData.get("status") as string;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const context = await loadTaskStatusGuardContext(taskId, orgId);
      assertTaskStatusTransitionContract(context, nextStatus);
      await dbAdmin
        .update(tasks)
        .set({ status: nextStatus as "open" | "completed" | "cancelled" })
        .where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)));
      invalidate.adminTasks();
    },
    { action: "updateTaskStatus", extra: { taskId, nextStatus } },
  );
}

export async function updateTaskAssignee(formData: FormData) {
  const taskId = formData.get("taskId") as string;
  const assigneeId = formData.get("assigneeId") as string;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      await assertAssigneeInEvent(orgId, await loadTaskEventId(orgId, taskId), assigneeId || null);
      await dbAdmin
        .update(tasks)
        .set({ assigneeId: assigneeId || null })
        .where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)));
      invalidate.adminTasks();
    },
    { action: "updateTaskAssignee", extra: { taskId } },
  );
}

export async function deleteTask(formData: FormData) {
  const taskId = formData.get("taskId") as string;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      await dbAdmin.delete(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)));
      invalidate.adminTasks();
    },
    { action: "deleteTask", extra: { taskId } },
  );
}

export async function updateTask(formData: FormData) {
  const taskId = formData.get("taskId") as string;
  const nextStatus = formData.get("status") as string;

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const context = await loadTaskStatusGuardContext(taskId, orgId);
      assertTaskStatusTransitionContract(context, nextStatus);
      const assigneeId = (formData.get("assigneeId") as string) || null;
      await assertAssigneeInEvent(orgId, await loadTaskEventId(orgId, taskId), assigneeId);

      await dbAdmin
        .update(tasks)
        .set({
          title: formData.get("title") as string,
          description: (formData.get("description") as string) || null,
          notes: (formData.get("notes") as string) || null,
          phase: formData.get("phase") as "pre_event" | "build_week" | "burn_week" | "strike",
          priority: formData.get("priority") as "low" | "medium" | "high" | "urgent",
          status: nextStatus as "open" | "completed" | "cancelled",
          team: formData.get("team") as
            | "infrastructure"
            | "kitchen"
            | "power"
            | "water"
            | "entertainment"
            | "logistics"
            | "placement"
            | "general"
            | "lounge",
          estimatedDurationHours: parseEstimatedHours(formData.get("estimatedHours")),
          dueDate: (formData.get("dueDate") as string) || null,
          assigneeId,
        })
        .where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)));

      invalidate.adminTasks();
    },
    { action: "updateTask", extra: { taskId, nextStatus } },
  );
}

export async function toggleTaskComplete(formData: FormData) {
  const taskId = formData.get("taskId") as string;
  const completed = formData.get("completed") === "true";

  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const context = await loadTaskStatusGuardContext(taskId, orgId);

      if (completed) {
        if (context.task.status === "completed") return;
        assertTaskStatusTransitionContract(context, "completed");
        await dbAdmin
          .update(tasks)
          .set({ status: "completed" })
          .where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)));
      } else {
        if (context.task.status !== "completed") return;
        assertTaskStatusTransitionContract(context, "open");
        await dbAdmin
          .update(tasks)
          .set({ status: "open" })
          .where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)));
      }
      invalidate.adminTasks();
    },
    { action: "toggleTaskComplete", extra: { taskId, completed } },
  );
}
