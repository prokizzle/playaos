/**
 * PLA-1185 — structural coverage for the per-camp application-audit and
 * webhook-alert cron functions.
 *
 * Both functions re-raise after logging, and run with `search_path = ''`, so a
 * single unqualified name turns a live daily run into a failure. These tests
 * pin that, the per-camp grouping, and the log-only contract. Execution is
 * covered by pla1185-org-aware-cron-audits.integration.test.ts under
 * `pnpm test:rls`; this suite guards the SQL text only.
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(__dirname, "../../../..");
const MIGRATION = join(REPO_ROOT, "supabase/migrations/20260914022435_pla1185_org_aware_cron_audits.sql");

// Strip `--` comments: the migration explains what it deliberately avoids, and
// asserting on raw text would fail on the explanation.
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

const FUNCTIONS = ["cron_application_audit", "cron_webhook_alerts"] as const;

describe("PLA-1185 org-aware cron audits migration", () => {
  it.each(FUNCTIONS)("%s keeps its signature and runs SECURITY DEFINER with an empty search_path", (name) => {
    const body = functionBody(name);
    expect(body).toMatch(/RETURNS void\s+LANGUAGE plpgsql\s+SECURITY DEFINER\s+SET search_path = ''/i);
  });

  it.each(FUNCTIONS)("%s schema-qualifies every relation and function", (name) => {
    const body = functionBody(name);
    const unqualifiedRelations = [...body.matchAll(/\b(?:FROM|JOIN)\s+(?!public\.|pg_catalog\.)([a-z_][\w.]*)/gi)].map(
      (m) => m[1],
    );
    expect(unqualifiedRelations).toEqual([]);
    expect(body).not.toMatch(/(?<!pg_catalog\.)\bnow\(\)/i);
    expect(body).not.toMatch(/(?<!pg_catalog\.)\bcount\(/i);
  });

  it.each(FUNCTIONS)("%s logs the failure and re-raises", (name) => {
    expect(functionBody(name)).toMatch(
      /EXCEPTION WHEN OTHERS THEN\s+RAISE WARNING '[^']*FAILED: % \(SQLSTATE: %\)'[^;]*;\s+RAISE;/i,
    );
  });

  it("application audit groups by camp and only accepts a booking from the same camp", () => {
    const body = functionBody("cron_application_audit");
    expect(body).toMatch(/a\.status = 'interview_scheduled'/);
    expect(body).toMatch(/ib\.application_id = a\.id/);
    expect(body).toMatch(/ib\.org_id = a\.org_id/);
    expect(body).toMatch(/ib\.status = 'confirmed'/);
    expect(body).toMatch(/ib\.ends_at > pg_catalog\.now\(\)/);
    expect(body).toMatch(/FROM public\.applications a\s+JOIN public\.organizations o ON o\.id = a\.org_id/);
    expect(body).toMatch(/GROUP BY a\.org_id, o\.slug/);
    expect(body).toMatch(/RAISE WARNING 'cron:application-audit: camp % \(org %\)/);
    expect(body).toMatch(/RAISE LOG 'cron:application-audit: completed \(% desync''d\)', desync_count;/);
  });

  it("webhook alerts group by camp and provider", () => {
    const body = functionBody("cron_webhook_alerts");
    expect(body).toMatch(/w\.processing_status = 'failed'/);
    expect(body).toMatch(/w\.created_at >= pg_catalog\.now\(\) - interval '6 hours'/);
    expect(body).toMatch(/FROM public\.webhook_logs w\s+JOIN public\.organizations o ON o\.id = w\.org_id/);
    expect(body).toMatch(/GROUP BY w\.org_id, o\.slug, w\.provider/);
    expect(body).toMatch(/RAISE WARNING 'cron:webhook-alerts: camp % \(org %\): % % webhook failures in last 6h'/);
    expect(body).toMatch(/RAISE LOG 'cron:webhook-alerts: completed \(% failures in last 6h\)', failure_count;/);
  });

  it("stays log-only and leaves the schedules alone", () => {
    expect(code).not.toMatch(/net\.http_post/i);
    expect(code).not.toMatch(/pgmq/i);
    expect(code).not.toMatch(/notification_log/i);
    expect(code).not.toMatch(/cron\.(?:un)?schedule/i);
    expect(code).not.toMatch(/\b(?:INSERT INTO|UPDATE\s+public\.|DELETE FROM)\b/i);
  });

  it.each(FUNCTIONS)("%s is executable by service_role only", (name) => {
    expect(code).toMatch(
      new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\(\\) FROM PUBLIC, anon, authenticated;`, "i"),
    );
    expect(code).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name}\\(\\) TO service_role;`, "i"));
  });
});
