import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { taskStatus } from "../schema/enums";
import { tasks } from "../schema/tasks";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260812210000_pla_86_task_status_simplification.sql";

function resolveMigrationPath(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, MIGRATION_RELATIVE);
    if (existsSync(candidate)) {
      return candidate;
    }
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${MIGRATION_RELATIVE} from ${process.cwd()}`);
}

const migrationSql = readFileSync(resolveMigrationPath(), "utf8");

const TASK_VIEWS = [
  "build_week_tasks_by_day",
  "mob_required_tasks",
  "overdue_tasks",
  "task_tree",
  "tasks_by_phase",
  "tasks_by_team",
] as const;

/**
 * PLA-86: task_status collapsed to open/completed/cancelled and dependent views
 * were recreated with security_invoker so PostgREST reads respect RLS.
 */
describe("PLA-86 task status simplification migration", () => {
  it("maps legacy statuses into open before swapping the enum", () => {
    expect(migrationSql).toMatch(/WHEN 'not_started' THEN 'open'/i);
    expect(migrationSql).toMatch(/WHEN 'in_progress' THEN 'open'/i);
    expect(migrationSql).toMatch(/WHEN 'blocked' THEN 'open'/i);
    expect(migrationSql).toMatch(/WHEN 'completed' THEN 'completed'/i);
    expect(migrationSql).toMatch(/WHEN 'cancelled' THEN 'cancelled'/i);
  });

  it("creates the three-value task_status enum", () => {
    expect(migrationSql).toMatch(/create type "public"\."task_status" as enum \('open', 'completed', 'cancelled'\)/i);
  });

  it("adds tasks.start_date for soft scheduling", () => {
    expect(migrationSql).toMatch(/add column "start_date" "date"/i);
    const columns = getTableColumns(tasks);
    expect(columns.startDate).toBeDefined();
  });

  it("Drizzle taskStatus enum matches the simplified values", () => {
    expect(taskStatus.enumValues).toEqual(["open", "completed", "cancelled"]);
  });

  it("recreates every dependent task view with security_invoker", () => {
    for (const view of TASK_VIEWS) {
      expect(migrationSql).toMatch(
        new RegExp(`create or replace view "public"\\."${view}" with \\(security_invoker = true\\)`, "i"),
      );
    }
  });

  it("tasks_by_team aggregates the simplified status buckets", () => {
    const viewSql = migrationSql.slice(migrationSql.indexOf('CREATE OR REPLACE VIEW "public"."tasks_by_team"'));
    expect(viewSql).toMatch(/status = 'open'::task_status/i);
    expect(viewSql).toMatch(/status = 'completed'::task_status/i);
    expect(viewSql).toMatch(/status = 'cancelled'::task_status/i);
    expect(viewSql).not.toMatch(/not_started/i);
    expect(viewSql).not.toMatch(/in_progress/i);
    expect(viewSql).not.toMatch(/'blocked'::task_status/i);
  });
});
