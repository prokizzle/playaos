import { describe, expect, it } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * PLA-1034. The embedding pipeline failed 54 times over ~5 hours emitting no
 * signal, because ADR-070 has search degrade to lexical when the credential is
 * missing — nothing user-facing errors. These assertions pin the alert branches
 * so a future edit cannot quietly drop the one that would have caught it.
 *
 * Behaviour was verified against a local `supabase db reset` across all six
 * cases (silent-when-empty, never_run, never_configured, embedding_failing,
 * stuck, and silent-when-fully-embedded). This suite guards the SQL text; it is
 * not a substitute for that run.
 */

const MIGRATION_RELATIVE = "supabase/migrations/20260805181854_pla1034_bm_embedding_alerts.sql";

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

describe("PLA-1034 BM embedding alerts", () => {
  it("defines the alert function and schedules it hourly", () => {
    expect(migrationSql).toMatch(/create or replace function public\.cron_bm_embedding_alerts\(\)/i);
    expect(migrationSql).toMatch(/cron\.schedule\(\s*'cron-bm-embedding-alerts'/i);
    // :25 — after enqueue-bm-sync (:00) and cron-bm-sync-alerts (:15), so a fresh
    // sync has enqueued embedding jobs and they have had time to run.
    expect(migrationSql).toMatch(/'25 \* \* \* \*'/);
    expect(migrationSql).toMatch(/cron\.unschedule\('cron-bm-embedding-alerts'\)/i);
  });

  it("alerts on the exact condition that went unnoticed", () => {
    // The literal must match the error bm-embed.ts throws
    // (`AI_GATEWAY_API_KEY is not set`), or this branch silently never fires.
    expect(migrationSql).toMatch(/AI_GATEWAY_API_KEY is not set/);
    expect(migrationSql).toMatch(/never_configured/);
  });

  it("covers every failure state", () => {
    for (const state of ["never_run", "never_configured", "embedding_failing", "run_orphaned", "stuck"]) {
      expect(migrationSql, `missing ${state} branch`).toContain(state);
    }
  });

  it("distinguishes an in-flight run from an orphaned one", () => {
    // bm-embed.ts writes status='running' before calling the Gateway and only
    // rewrites it on completion, so a crash leaves the row 'running' forever.
    // Skipping every 'running' run (the obvious fix) would make an orphan
    // permanently silent — the blind spot this whole function exists to remove.
    // So the branch must be gated on age, not on the status alone.
    expect(migrationSql).toMatch(/IF latest_status = 'running' THEN/i);
    expect(migrationSql).toMatch(/latest_started_at < now\(\) - orphan_after/i);
  });

  it("only calls a backlog stuck while rows remain unembedded", () => {
    // The subtle one. A fully-embedded resource-year correctly stops producing
    // runs, so last_success_at ages forever. Gating staleness on age alone would
    // fire permanently on a healthy pipeline — which is how alerts get muted.
    expect(migrationSql).toMatch(/unembedded_rows > 0/);
  });

  it("stays silent when nothing is mirrored yet", () => {
    // BM not having published a resource-year is the sync alert's business.
    expect(migrationSql).toMatch(/IF mirror_rows = 0 THEN\s*\r?\n\s*CONTINUE;/i);
  });

  it("does not couple the backlog check to the embedding model", () => {
    // bm_embedding_candidates() takes the model as a parameter, so using it here
    // would hardcode the literal from bm-embed.ts. Drift would make this alert
    // mismeasure confidently against the wrong model — the exact silent-failure
    // class it exists to remove.
    // Strip `--` comments first: the migration names both deliberately, to
    // record *why* they are avoided. Asserting on raw text would fail on the
    // explanation and push a future author to delete the rationale.
    const code = migrationSql
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n");
    expect(code).not.toMatch(/bm_embedding_candidates/);
    expect(code).not.toMatch(/text-embedding-3-small/);
  });

  it("is locked down to service_role", () => {
    expect(migrationSql).toMatch(/revoke all on function public\.cron_bm_embedding_alerts\(\) from public/i);
    expect(migrationSql).toMatch(/grant execute on function public\.cron_bm_embedding_alerts\(\) to service_role/i);
  });
});
