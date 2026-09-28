/**
 * Configurable task categories (phase, priority, status, team).
 * Data lives in task_phases, task_priorities, task_statuses, task_teams.
 *
 * NOTE: These tables are not yet in the Drizzle schema. Queries use
 * dbAdmin.execute (raw SQL) until the tables are migrated with multi-tenant support.
 */

import { unstable_cache } from "next/cache";

import { dbAdmin } from "@playa-os/db/client";
import { sql } from "drizzle-orm";

export interface TaskPhase {
  slug: string;
  label: string;
  sort_order: number;
}

export interface TaskPriority {
  slug: string;
  label: string;
  sort_order: number;
  badge_color: string | null;
}

export interface TaskStatusRow {
  slug: string;
  label: string;
  sort_order: number;
  badge_color: string | null;
  is_completed: boolean;
  is_terminal: boolean;
}

export interface TaskTeam {
  slug: string;
  label: string;
  sort_order: number;
}

const CACHE_KEY = ["task_categories"] as const;
const CACHE_TTL = 60;

async function fetchTaskPhasesUncached(): Promise<TaskPhase[]> {
  try {
    const result = await dbAdmin.execute(sql`SELECT slug, label, sort_order FROM task_phases ORDER BY sort_order ASC`);
    return (result ?? []) as unknown as TaskPhase[];
  } catch {
    return getFallbackPhases();
  }
}

async function fetchTaskPrioritiesUncached(): Promise<TaskPriority[]> {
  try {
    const result = await dbAdmin.execute(
      sql`SELECT slug, label, sort_order, badge_color FROM task_priorities ORDER BY sort_order ASC`,
    );
    return (result ?? []) as unknown as TaskPriority[];
  } catch {
    return getFallbackPriorities();
  }
}

async function fetchTaskStatusesUncached(): Promise<TaskStatusRow[]> {
  try {
    const result = await dbAdmin.execute(
      sql`SELECT slug, label, sort_order, badge_color, is_completed, is_terminal FROM task_statuses ORDER BY sort_order ASC`,
    );
    return (result ?? []) as unknown as TaskStatusRow[];
  } catch {
    return getFallbackStatuses();
  }
}

async function fetchTaskTeamsUncached(): Promise<TaskTeam[]> {
  try {
    const result = await dbAdmin.execute(sql`SELECT slug, label, sort_order FROM task_teams ORDER BY sort_order ASC`);
    return (result ?? []) as unknown as TaskTeam[];
  } catch {
    return getFallbackTeams();
  }
}

export async function getTaskPhases(): Promise<TaskPhase[]> {
  return unstable_cache(fetchTaskPhasesUncached, [...CACHE_KEY, "phases"], { revalidate: CACHE_TTL })();
}

export async function getTaskPriorities(): Promise<TaskPriority[]> {
  return unstable_cache(fetchTaskPrioritiesUncached, [...CACHE_KEY, "priorities"], { revalidate: CACHE_TTL })();
}

export async function getTaskStatuses(): Promise<TaskStatusRow[]> {
  return unstable_cache(fetchTaskStatusesUncached, [...CACHE_KEY, "statuses"], { revalidate: CACHE_TTL })();
}

export async function getTaskTeams(): Promise<TaskTeam[]> {
  return unstable_cache(fetchTaskTeamsUncached, [...CACHE_KEY, "teams"], { revalidate: CACHE_TTL })();
}

/** Slug that means "completed" for dependency/contract logic. */
export async function getCompletedStatusSlug(): Promise<string> {
  const statuses = await getTaskStatuses();
  const row = statuses.find((s) => s.is_completed);
  return row?.slug ?? "completed";
}

/** All slugs that are terminal (completed, cancelled, etc.). */
export async function getTerminalStatusSlugs(): Promise<string[]> {
  const statuses = await getTaskStatuses();
  return statuses.filter((s) => s.is_terminal).map((s) => s.slug);
}

/** Build label maps for UI (slug -> label). */
export function toLabelMap<T extends { slug: string; label: string }>(rows: T[]): Record<string, string> {
  return Object.fromEntries(rows.map((r) => [r.slug, r.label]));
}

/** Contract options for task status transitions, derived from the status rows. */
export function statusContractOptions(statusRows: TaskStatusRow[]) {
  return {
    allowedStatusSlugs: statusRows.map((s) => s.slug),
    completedSlug: statusRows.find((s) => s.is_completed)?.slug ?? "completed",
    cancelledSlug: statusRows.find((s) => s.is_terminal && !s.is_completed)?.slug ?? "cancelled",
    terminalSlugs: statusRows.filter((s) => s.is_terminal).map((s) => s.slug),
  };
}

/** Build badge color map (slug -> DaisyUI badge class). */
export function toBadgeColorMap(rows: { slug: string; badge_color: string | null }[]): Record<string, string> {
  return Object.fromEntries(rows.map((r) => [r.slug, r.badge_color?.trim() ? r.badge_color : "badge-ghost"]));
}

function getFallbackPhases(): TaskPhase[] {
  return [
    { slug: "pre_event", label: "Pre-Event", sort_order: 10 },
    { slug: "build_week", label: "Build Week", sort_order: 20 },
    { slug: "burn_week", label: "Burn Week", sort_order: 30 },
    { slug: "strike", label: "Strike", sort_order: 40 },
  ];
}

function getFallbackPriorities(): TaskPriority[] {
  return [
    { slug: "low", label: "Low", sort_order: 10, badge_color: "badge-ghost" },
    { slug: "medium", label: "Medium", sort_order: 20, badge_color: "badge-info" },
    { slug: "high", label: "High", sort_order: 30, badge_color: "badge-warning" },
    { slug: "urgent", label: "Urgent", sort_order: 40, badge_color: "badge-error" },
  ];
}

function getFallbackStatuses(): TaskStatusRow[] {
  return [
    {
      slug: "open",
      label: "Open",
      sort_order: 10,
      badge_color: "badge-ghost",
      is_completed: false,
      is_terminal: false,
    },
    {
      slug: "completed",
      label: "Completed",
      sort_order: 30,
      badge_color: "badge-success",
      is_completed: true,
      is_terminal: true,
    },
    {
      slug: "cancelled",
      label: "Cancelled",
      sort_order: 50,
      badge_color: "badge-neutral",
      is_completed: false,
      is_terminal: true,
    },
  ];
}

function getFallbackTeams(): TaskTeam[] {
  return [
    { slug: "infrastructure", label: "Infrastructure", sort_order: 10 },
    { slug: "kitchen", label: "Kitchen", sort_order: 20 },
    { slug: "power", label: "Power", sort_order: 30 },
    { slug: "water", label: "Water", sort_order: 40 },
    { slug: "entertainment", label: "Entertainment", sort_order: 50 },
    { slug: "logistics", label: "Logistics", sort_order: 60 },
    { slug: "placement", label: "Placement", sort_order: 70 },
    { slug: "general", label: "General", sort_order: 80 },
    { slug: "lounge", label: "Lounge", sort_order: 90 },
  ];
}
