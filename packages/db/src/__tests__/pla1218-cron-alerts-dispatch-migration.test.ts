/**
 * PLA-1218 — structural coverage for soft-dispatch of Node cron alert jobs.
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(__dirname, "../../../..");
const MIGRATION = join(REPO_ROOT, "supabase/migrations/20260917030000_pla1218_cron_alerts_dispatch.sql");

const code = readFileSync(MIGRATION, "utf8")
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

function functionBody(name: string): string {
  const start = code.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(\\)`, "i"));
  expect(start, `missing definition of public.${name}()`).toBeGreaterThanOrEqual(0);
  const end = code.indexOf("$$;", start);
  expect(end, `unterminated body for public.${name}()`).toBeGreaterThan(start);
  return code.slice(start, end);
}

const FUNCTIONS = ["cron_application_audit", "cron_webhook_alerts", "cron_scheduled_job_alerts"] as const;

describe("PLA-1218 cron alerts dispatch migration", () => {
  it.each(FUNCTIONS)("%s soft-dispatches its Node job only when Vault is armed", (name) => {
    const body = functionBody(name);
    expect(body).toMatch(/vault\.decrypted_secrets/);
    expect(body).toMatch(/name = 'api_base_url'/);
    expect(body).toMatch(/name = 'scheduled_jobs_key'/);
    expect(body).toMatch(/nullif\(pg_catalog\.btrim\(decrypted_secret/);
    expect(body).toMatch(/IF v_armed THEN/);
    expect(body).toMatch(/PERFORM public\._invoke_scheduled_job\('/);
    expect(body).toMatch(/skipping node dispatch \(Vault secrets unset\)/);
  });

  it("maps each SQL cron to the matching Node job name", () => {
    expect(functionBody("cron_application_audit")).toMatch(
      /PERFORM public\._invoke_scheduled_job\('application-audit'\);/,
    );
    expect(functionBody("cron_webhook_alerts")).toMatch(/PERFORM public\._invoke_scheduled_job\('webhook-alerts'\);/);
    expect(functionBody("cron_scheduled_job_alerts")).toMatch(
      /PERFORM public\._invoke_scheduled_job\('scheduled-job-alerts'\);/,
    );
  });

  it("schedules the hourly watchdog idempotently", () => {
    expect(code).toMatch(/cron\.schedule\(\s*'cron-scheduled-job-alerts'/);
    expect(code).toMatch(/IF NOT EXISTS \(SELECT 1 FROM cron\.job WHERE jobname = 'cron-scheduled-job-alerts'\)/);
    expect(code).toMatch(/'0 \* \* \* \*'/);
  });

  it("does not touch other cron.schedule entries", () => {
    expect(code).not.toMatch(/cron\.(?:un)?schedule\([^)]*application-audit/i);
    expect(code).not.toMatch(/cron\.(?:un)?schedule\([^)]*webhook-alerts/i);
  });
});
