import type { SupabaseClient } from "@supabase/supabase-js";

import { ContractError } from "@/lib/contracts";
import {
  assertCanComplete,
  assertDependenciesMet,
  assertSafetyCriticalPreconditions,
  assertValidTaskStatus,
  assertValidTaskStatusTransition,
  type TaskDependency,
  type TaskStatus,
} from "@/lib/contracts/tasks";
import type { Database } from "@/types/database";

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

function toTaskDependencyRows(
  rows: Database["public"]["Functions"]["check_task_dependencies"]["Returns"],
): TaskDependency[] {
  return rows.map((row) => ({
    id: row.dependency_id,
    status: row.dependency_status,
    title: row.dependency_title,
  }));
}

export async function loadTaskStatusGuardContext(
  supabase: SupabaseClient<Database>,
  taskId: string,
): Promise<TaskStatusGuardContext> {
  const { data: task, error: fetchError } = await supabase
    .from("tasks")
    .select("id, title, status, is_safety_critical, assignee_id, dependencies")
    .eq("id", taskId)
    .single();

  if (fetchError) {
    // PGRST116 = "no rows returned" from .single() — that's a legitimate not-found
    if (fetchError.code === "PGRST116") {
      throw new ContractError("Task not found", "precondition");
    }
    // Any other DB error is infrastructure, not a contract violation — rethrow as-is
    throw fetchError;
  }

  if (!task) {
    throw new ContractError("Task not found", "precondition");
  }

  const dependencyIds = task.dependencies ?? [];

  if (dependencyIds.length === 0) {
    return { task, dependencies: [] };
  }

  const { data: dependencyRows, error: depsError } = await supabase.rpc("check_task_dependencies", { task_id: taskId });
  if (depsError) {
    throw depsError;
  }

  const dependencies = toTaskDependencyRows(dependencyRows ?? []);
  const returnedIds = new Set(dependencies.map((d) => d.id));
  const missing = dependencyIds.filter((id) => !returnedIds.has(id));

  if (missing.length > 0) {
    for (const id of missing) {
      dependencies.push({
        id,
        status: null,
        title: `Missing dependency (${id})`,
      });
    }
  }

  return { task, dependencies };
}

/**
 * Enforce the runtime contract for a single task status transition.
 *
 * Note: This does not mutate DB state; it only throws on contract violations.
 */
export function assertTaskStatusTransitionContract(
  context: TaskStatusGuardContext,
  nextStatus: string,
): asserts nextStatus is TaskStatus {
  assertValidTaskStatus(nextStatus);

  const from = context.task.status;
  const to = nextStatus;

  assertValidTaskStatusTransition(from, to);

  // Same-state transitions (e.g. completed -> completed) are valid no-ops; skip guards below.
  if (from === to) return;

  const isSafetyCritical = context.task.is_safety_critical ?? false;

  if (from === "not_started" && to === "in_progress") {
    if (isSafetyCritical) {
      assertSafetyCriticalPreconditions({ is_safety_critical: true, status: from }, context.dependencies);
    } else {
      assertDependenciesMet(context.dependencies);
    }
  }

  if (to === "completed") {
    assertCanComplete({
      status: from,
      is_safety_critical: isSafetyCritical,
      dependencies: context.dependencies,
    });
  }
}
