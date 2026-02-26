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
    status: row.dependency_status as TaskStatus | null,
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

  const typedTask: TaskForStatusGuard = {
    ...task,
    status: task.status as TaskStatus,
  };

  const dependencyIds = typedTask.dependencies ?? [];

  if (dependencyIds.length === 0) {
    return { task: typedTask, dependencies: [] };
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

  return { task: typedTask, dependencies };
}

export interface TaskStatusContractOptions {
  /** Allowed status slugs (from task_statuses). When provided, used by assertValidTaskStatus. */
  allowedStatusSlugs?: readonly string[];
  /** Slug that means "completed" (task_statuses.is_completed). Used for dependency and completion checks. */
  completedSlug?: string;
  /** Slug that means "cancelled" (terminal). Used by assertCanComplete. */
  cancelledSlug?: string;
}

/**
 * Enforce the runtime contract for a single task status transition.
 * Pass options when using configurable task statuses (task_statuses table).
 */
export function assertTaskStatusTransitionContract(
  context: TaskStatusGuardContext,
  nextStatus: string,
  options?: TaskStatusContractOptions,
): asserts nextStatus is TaskStatus {
  const completedSlug = options?.completedSlug ?? "completed";
  const cancelledSlug = options?.cancelledSlug ?? "cancelled";

  assertValidTaskStatus(nextStatus, options?.allowedStatusSlugs);

  const from = context.task.status;
  const to = nextStatus;

  assertValidTaskStatusTransition(from, to);

  if (from === to) return;

  const isSafetyCritical = context.task.is_safety_critical ?? false;

  if (from === "not_started" && to === "in_progress") {
    if (isSafetyCritical) {
      assertSafetyCriticalPreconditions(
        { is_safety_critical: true, status: from },
        context.dependencies,
        completedSlug,
      );
    } else {
      assertDependenciesMet(context.dependencies, completedSlug);
    }
  }

  if (to === completedSlug) {
    assertCanComplete(
      {
        status: from,
        is_safety_critical: isSafetyCritical,
        dependencies: context.dependencies,
      },
      completedSlug,
      cancelledSlug,
    );
  }
}
