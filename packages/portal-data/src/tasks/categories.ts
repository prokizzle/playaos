/**
 * Task categories (phase, priority, status, team).
 *
 * These are fixed to the built-in values. A per-camp configurable set
 * (`task_phases` / `task_priorities` / `task_statuses` / `task_teams`) was never
 * migrated — no table, no writer, no admin surface — so it was retired rather
 * than carried as dead reads that always fell back (PLA-1283). Reintroduce a
 * table when a camp actually needs to edit the set.
 */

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

const TASK_PHASES: TaskPhase[] = [
  { slug: "pre_event", label: "Pre-Event", sort_order: 10 },
  { slug: "build_week", label: "Build Week", sort_order: 20 },
  { slug: "burn_week", label: "Burn Week", sort_order: 30 },
  { slug: "strike", label: "Strike", sort_order: 40 },
];

const TASK_PRIORITIES: TaskPriority[] = [
  { slug: "low", label: "Low", sort_order: 10, badge_color: "badge-ghost" },
  { slug: "medium", label: "Medium", sort_order: 20, badge_color: "badge-info" },
  { slug: "high", label: "High", sort_order: 30, badge_color: "badge-warning" },
  { slug: "urgent", label: "Urgent", sort_order: 40, badge_color: "badge-error" },
];

const TASK_STATUSES: TaskStatusRow[] = [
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

const TASK_TEAMS: TaskTeam[] = [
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

export async function getTaskPhases(): Promise<TaskPhase[]> {
  return TASK_PHASES;
}

export async function getTaskPriorities(): Promise<TaskPriority[]> {
  return TASK_PRIORITIES;
}

export async function getTaskStatuses(): Promise<TaskStatusRow[]> {
  return TASK_STATUSES;
}

export async function getTaskTeams(): Promise<TaskTeam[]> {
  return TASK_TEAMS;
}

/** Slug that means "completed" for dependency/contract logic. */
export async function getCompletedStatusSlug(): Promise<string> {
  return TASK_STATUSES.find((s) => s.is_completed)?.slug ?? "completed";
}

/** All slugs that are terminal (completed, cancelled, etc.). */
export async function getTerminalStatusSlugs(): Promise<string[]> {
  return TASK_STATUSES.filter((s) => s.is_terminal).map((s) => s.slug);
}

/** Build label maps for UI (slug -> label). */
export function toLabelMap<T extends { slug: string; label: string }>(rows: T[]): Record<string, string> {
  return Object.fromEntries(rows.map((r) => [r.slug, r.label]));
}

/** Build badge color map (slug -> DaisyUI badge class). */
export function toBadgeColorMap(rows: { slug: string; badge_color: string | null }[]): Record<string, string> {
  return Object.fromEntries(rows.map((r) => [r.slug, r.badge_color?.trim() ? r.badge_color : "badge-ghost"]));
}
