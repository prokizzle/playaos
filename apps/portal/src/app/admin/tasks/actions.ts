"use server";

import { dbAdmin } from "@playa-os/db/client";
import { tasks } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { getTaskStatuses } from "@playa-os/portal-data/tasks/categories";
import {
  assertTaskStatusTransitionContract,
  loadTaskStatusGuardContext,
} from "@playa-os/portal-data/tasks/task-status-contract";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

function parseEstimatedHours(value: FormDataEntryValue | null) {
  if (value == null || value === "") return null;
  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? String(parsed) : null;
}

export async function createTask(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) throw new ValidationError("No active camp year");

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
        assigneeId: (formData.get("assigneeId") as string) || null,
        year: activeYear.year,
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
      const statusRows = await getTaskStatuses();
      const contractOptions = {
        allowedStatusSlugs: statusRows.map((s) => s.slug),
        completedSlug: statusRows.find((s) => s.is_completed)?.slug ?? "completed",
        cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
      };

      const context = await loadTaskStatusGuardContext(taskId, orgId);
      assertTaskStatusTransitionContract(context, nextStatus, contractOptions);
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
      const statusRows = await getTaskStatuses();
      const contractOptions = {
        allowedStatusSlugs: statusRows.map((s) => s.slug),
        completedSlug: statusRows.find((s) => s.is_completed)?.slug ?? "completed",
        cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
      };

      const context = await loadTaskStatusGuardContext(taskId, orgId);
      assertTaskStatusTransitionContract(context, nextStatus, contractOptions);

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
          assigneeId: (formData.get("assigneeId") as string) || null,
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
      const statusRows = await getTaskStatuses();
      const completedSlug = statusRows.find((s) => s.is_completed)?.slug ?? "completed";
      const contractOptions = {
        allowedStatusSlugs: statusRows.map((s) => s.slug),
        completedSlug,
        cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
      };

      const context = await loadTaskStatusGuardContext(taskId, orgId);

      if (completed) {
        if (context.task.status === completedSlug) return;
        assertTaskStatusTransitionContract(context, completedSlug, contractOptions);
        await dbAdmin
          .update(tasks)
          .set({ status: completedSlug as "open" | "completed" | "cancelled" })
          .where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)));
      } else {
        if (context.task.status !== completedSlug) return;
        assertTaskStatusTransitionContract(context, "open", contractOptions);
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
