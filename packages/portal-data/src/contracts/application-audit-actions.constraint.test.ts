import { describe, expect, it } from "vitest";

import { APPLICATION_AUDIT_ACTION_LABELS, APPLICATION_AUDIT_ACTIONS } from "./application-audit-actions";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * The database CHECK and the TypeScript const must agree (PLA-980).
 *
 * They drifted once already, and the failure mode was silent and severe: the audit insert
 * shares a transaction with the state change it records, so a rejected action value
 * aborted the whole transaction. Five admin actions — waitlist, red flag, interviewer
 * assignment, interview completion, manual scheduling — failed outright in production, and
 * nothing surfaced it, because a clean rollback leaves no evidence behind.
 *
 * Static analysis over the migration files, so it runs in CI without a database.
 */

function resolveMigrationsDir(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const candidate = resolve(dir, "supabase/migrations");
    try {
      readdirSync(candidate);
      return candidate;
    } catch {
      // not a dir or missing — walk up and try the parent
    }
    dir = dirname(dir);
  }
  throw new Error("Could not locate supabase/migrations directory");
}

/** The action values in the LAST migration that defines the constraint — later migrations
 *  supersede earlier ones, so ordering by filename is what the database actually sees. */
function constraintActionsFromMigrations(): string[] {
  const dir = resolveMigrationsDir();
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  let latest: string | null = null;
  for (const file of files) {
    const sql = readFileSync(resolve(dir, file), "utf8");
    // Match the CHECK body of any statement defining application_audit_logs_action_check.
    const re = /application_audit_logs_action_check[\s\S]*?CHECK\s*\(([\s\S]*?)\)\s*\)\s*;/gi;
    let m: RegExpExecArray | null;
    // biome-ignore lint/suspicious/noAssignInExpressions: standard exec loop
    while ((m = re.exec(sql))) latest = m[1];
  }
  if (!latest) throw new Error("No migration defines application_audit_logs_action_check");

  return [...latest.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
}

describe("application_audit_logs action contract", () => {
  it("the CHECK constraint permits exactly the actions the code may write", () => {
    const inConstraint = new Set(constraintActionsFromMigrations());
    const inCode = new Set<string>(APPLICATION_AUDIT_ACTIONS);

    const missingFromConstraint = [...inCode].filter((a) => !inConstraint.has(a));
    const missingFromCode = [...inConstraint].filter((a) => !inCode.has(a));

    // Missing-from-constraint is the dangerous direction: the insert shares a transaction
    // with the state change, so the DB rejecting a value rolls back the admin's action.
    expect(missingFromConstraint, "actions the code writes that the CHECK would REJECT").toEqual([]);
    // The reverse is only dead weight, but it means the two have diverged either way.
    expect(missingFromCode, "actions the CHECK allows that the code never writes").toEqual([]);
  });

  it("every action has a display label", () => {
    // Record<ApplicationAuditAction, string> makes this exhaustive at compile time; this
    // catches a label left as an empty string.
    for (const action of APPLICATION_AUDIT_ACTIONS) {
      expect(APPLICATION_AUDIT_ACTION_LABELS[action]?.trim()).toBeTruthy();
    }
  });
});
