import { dbAdmin } from "@playa-os/db/client";
import { tasks } from "@playa-os/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { ContractError } from "../contracts";
import {
  assertCanComplete,
  assertValidTaskStatus,
  assertValidTaskStatusTransition,
  type TaskDependency,
  type TaskStatus,
} from "../contracts/tasks";

interface TaskForStatusGuard {
  id: string;
  title: string;
  status: TaskStatus;
  is_safety_critical: boolean | null;
  assignee_id: string | null;
  dependencies: string[] | null;
}

export interface TaskStatusGuardContext {
  task: TaskForStatusGuard;
  dependencies: TaskDependency[];
}

export async function loadTaskStatusGuardContext(taskId: string, orgId?: string): Promise<TaskStatusGuardContext> {
  const task = await dbAdmin.query.tasks.findFirst({
    columns: {
      id: true,
      title: true,
      status: true,
      isSafetyCritical: true,
      assigneeId: true,
      dependencies: true,
    },
    where: orgId ? and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)) : eq(tasks.id, taskId),
  });

  if (!task) {
    throw new ContractError("Task not found", "precondition");
  }

  const typedTask: TaskForStatusGuard = {
    id: task.id,
    title: task.title,
    status: task.status as TaskStatus,
    is_safety_critical: task.isSafetyCritical ?? null,
    assignee_id: task.assigneeId ?? null,
    dependencies: (task.dependencies as string[] | null) ?? null,
  };

  const dependencyIds = typedTask.dependencies ?? [];

  if (dependencyIds.length === 0) {
    return { task: typedTask, dependencies: [] };
  }

  // Fetch dependency tasks directly via Drizzle instead of the Supabase RPC
  const depRows = await dbAdmin.query.tasks.findMany({
    columns: { id: true, status: true, title: true },
    where: orgId ? and(inArray(tasks.id, dependencyIds), eq(tasks.orgId, orgId)) : inArray(tasks.id, dependencyIds),
  });

  const returnedIds = new Set(depRows.map((d) => d.id));
  const dependencies: TaskDependency[] = depRows.map((row) => ({
    id: row.id,
    status: row.status as TaskStatus | null,
    title: row.title,
  }));

  // Add placeholder entries for any dependency IDs that were not found
  const missing = dependencyIds.filter((id) => !returnedIds.has(id));
  for (const id of missing) {
    dependencies.push({
      id,
      status: null,
      title: `Missing dependency (${id})`,
    });
  }

  return { task: typedTask, dependencies };
}

const COMPLETED_SLUG = "completed";
const CANCELLED_SLUG = "cancelled";

/**
 * Enforce the runtime contract for a single task status transition against the
 * built-in status model (`open` / `completed` / `cancelled`).
 */
export function assertTaskStatusTransitionContract(
  context: TaskStatusGuardContext,
  nextStatus: string,
): asserts nextStatus is TaskStatus {
  assertValidTaskStatus(nextStatus);

  const from = context.task.status;
  const to = nextStatus;

  assertValidTaskStatusTransition(from, to);

  if (from === to) return;

  const isSafetyCritical = context.task.is_safety_critical ?? false;

  if (to === COMPLETED_SLUG) {
    assertCanComplete(
      {
        status: from,
        is_safety_critical: isSafetyCritical,
        dependencies: context.dependencies,
      },
      COMPLETED_SLUG,
      CANCELLED_SLUG,
    );
  }
}
