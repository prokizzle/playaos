/**
 * RLS Policy Audit (PLA-341)
 *
 * Asserts against `supabase/rls-snapshot.json`, the effective RLS posture generated from the
 * database (ADR-082). The generic rules come from `@prokizzle/pg-rls-snapshot` (ADR-140):
 * every table has RLS, every RLS table has a policy or is deny-all on purpose, every
 * browser-reachable policy is org- or user-scoped, admin-only tables guard SELECT, and no
 * exemption has gone stale. PlayaOS's guards and exemptions live in `./rls-audit-config.ts`.
 * The tests below that are specific to PlayaOS stay here.
 *
 * Runs in CI without a database — reads the snapshot and migration files from disk only.
 */

import { auditSnapshot, formatFindings, parseSnapshot, type Snapshot } from "@prokizzle/pg-rls-snapshot";
import { describe, expect, it } from "vitest";

import { ORG_GUARDS, rlsAuditConfig, USER_GUARDS } from "./rls-audit-config";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

// ---- helpers ----

/** Resolve the migrations directory from the current working directory. */
function resolveMigrationsDir(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const candidate = resolve(dir, "supabase/migrations");
    try {
      readdirSync(candidate);
      return candidate;
    } catch {
      // not a dir or missing
    }
    dir = dirname(dir);
  }
  throw new Error("Could not locate supabase/migrations directory");
}

/** Concatenate all migration SQL into one blob for cross-migration search. */
function allSql(): string {
  const dir = resolveMigrationsDir();
  return readdirSync(dir)
    .filter((f: string) => f.endsWith(".sql"))
    .map((f) => readFileSync(resolve(dir, f), "utf8"))
    .join("\n");
}

/**
 * The effective RLS posture, read from `supabase/rls-snapshot.json` (PLA-924).
 *
 * The audit used to derive this by regex-parsing the migrations, which cannot be correct:
 * `20260514175817_rls_select_policies_sweep.sql` enables RLS via
 * `EXECUTE format('ALTER TABLE public.%I ...')` over a catalog query, so the table list only
 * exists at migration time; 80 `DROP POLICY` statements retract earlier `CREATE POLICY`
 * statements; and DDL is written in both `public.x` and `"public"."x"` styles. Reading the
 * generated snapshot asserts against what the database actually enforces.
 *
 * Regenerate with `pnpm rls:snapshot`; `pnpm test:rls` fails if it is stale.
 */
function readSnapshot(): Snapshot {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const candidate = resolve(dir, "supabase/rls-snapshot.json");
    let text: string;
    try {
      text = readFileSync(candidate, "utf8");
    } catch {
      dir = dirname(dir);
      continue;
    }
    return parseSnapshot(text);
  }
  throw new Error("Could not locate supabase/rls-snapshot.json — regenerate with `pnpm rls:snapshot`");
}

interface PolicyInfo {
  name: string;
  table: string;
  body: string; // the full USING / WITH CHECK clause content
  roles: string[]; // grantees, from the snapshot
  cmd: string; // SELECT | INSERT | UPDATE | DELETE | ALL
}

/**
 * Roles a browser can actually authenticate as. Org/user scoping only has to hold for these:
 * a policy granted solely to a system role (e.g. `supabase_auth_admin`, which the Supabase auth
 * hook runs as) is a server-side grant and is out of scope for tenant scoping.
 */
const BROWSER_REACHABLE_ROLES = new Set(rlsAuditConfig.browserRoles);

const orgGuards = ORG_GUARDS.map((g) => new RegExp(g));
const userGuards = USER_GUARDS.map((g) => new RegExp(g));
const hasOrgGuard = (body: string) => orgGuards.some((g) => g.test(body));
const hasUserGuard = (body: string) => userGuards.some((g) => g.test(body));
const KNOWN_UNGATED_POLICIES = new Map(Object.entries(rlsAuditConfig.tables?.unscopedPolicies ?? {}));

// ---- the audit ----

describe("RLS policy audit (PLA-341)", () => {
  const snapshot = readSnapshot();
  const rlsTables = new Set(snapshot.tables.filter((t) => t.rls_enabled).map((t) => t.table));
  const policies = new Map<string, PolicyInfo[]>(
    snapshot.tables
      .filter((t) => t.policies.length > 0)
      .map((t) => [
        t.table,
        t.policies.map((p) => ({
          name: p.name.toLowerCase(),
          table: t.table,
          body: `USING (${p.using ?? ""})${p.with_check ? ` WITH CHECK (${p.with_check})` : ""}`,
          roles: p.roles,
          cmd: p.cmd,
        })),
      ]),
  );

  it("passes the pg-rls-snapshot audit (RLS on, policies present, scoped, admin-gated, no stale exemption)", () => {
    const findings = auditSnapshot(snapshot, rlsAuditConfig);
    if (findings.length > 0) expect.fail(formatFindings(findings));
  });

  it("core tenant tables have the expected policy coverage", () => {
    const coreTables = ["profiles", "applications", "payments", "dues_payments"];

    for (const table of coreTables) {
      expect(rlsTables.has(table), `${table}: RLS must be enabled`).toBe(true);

      const tblPolicies = policies.get(table);
      expect(tblPolicies?.length, `${table}: must have at least one policy`).toBeGreaterThanOrEqual(1);

      const knownUngated = KNOWN_UNGATED_POLICIES.get(table) ?? [];
      const missingOrgGuard = tblPolicies?.filter(
        (p) =>
          !hasOrgGuard(p.body) &&
          !knownUngated.includes(p.name) &&
          // Same rule as the scope check: a system-role grant is not browser-reachable.
          p.roles.some((r) => BROWSER_REACHABLE_ROLES.has(r)),
      );
      expect(missingOrgGuard?.length, `${table}: all policies must be org-scoped`).toBe(0);
    }
  });

  /**
   * ADR-061: a table is only safe to publish for Realtime once its SELECT policy holds
   * for a BROWSER session. Browser tokens carry only `sub` — session-mode logins get no
   * `org_id` claim (ADR-020/024) — so a policy keyed on `current_org_id()` evaluates to
   * deny-all there, and publishing the table adds WAL overhead while delivering nothing.
   *
   * This is the one realtime-facing path where the browser's own token reaches RLS;
   * server-rendered pages use dbAdmin and dbRls builds its own scoped token, which is why
   * the whole class of breakage stayed invisible for so long.
   */
  it("every table added to supabase_realtime has a sub-keyed SELECT policy", () => {
    // Publication membership is read from the snapshot, not from `ALTER PUBLICATION` statements.
    // PLA-977 was an *empty* publication — a state set outside migrations entirely — so parsing
    // the SQL could never have caught it.
    const published = new Set(
      snapshot.tables.filter((t) => t.publications.includes("supabase_realtime")).map((t) => t.table),
    );

    const offenders: string[] = [];
    for (const table of published) {
      const tblPolicies = policies.get(table) ?? [];
      if (tblPolicies.length === 0) {
        offenders.push(`${table}: published for Realtime but has no policy at all`);
        continue;
      }
      // Policies are OR'd, so one browser-reachable SELECT policy is what makes the table
      // deliverable; an org-keyed policy alongside it is harmless (it just never contributes
      // for a session token). The snapshot records cmd and roles, so this asserts the policy
      // that actually governs Realtime delivery rather than merely some sub-keyed policy.
      const deliverable = tblPolicies.some(
        (p) =>
          (p.cmd === "SELECT" || p.cmd === "ALL") &&
          p.roles.some((r) => BROWSER_REACHABLE_ROLES.has(r)) &&
          hasUserGuard(p.body),
      );
      if (!deliverable) {
        offenders.push(
          `${table}: published for Realtime but no policy is keyed on sub — ` +
            `browser sessions carry no org_id claim, so this delivers nothing (ADR-061)`,
        );
      }
    }

    if (offenders.length > 0) {
      expect.fail(
        `${offenders.length} realtime-published policy issue(s) — see ADR-061:\n${offenders.map((o) => `  - ${o}`).join("\n")}`,
      );
    }
  });

  it("migration sessions are denied to browser roles", () => {
    const sql = allSql();

    expect(rlsTables.has("migration_sessions"), "migration_sessions must have RLS enabled").toBe(true);
    expect(sql).toMatch(
      /revoke\s+all\s+on\s+table\s+public\.migration_sessions\s+from\s+public,\s*anon,\s*authenticated/i,
    );
    expect(sql).toMatch(/grant\s+all\s+on\s+table\s+public\.migration_sessions\s+to\s+postgres,\s*service_role/i);
    expect(policies.get("migration_sessions") ?? [], "deny-all table must not expose browser policies").toHaveLength(0);
  });

  it("email retry payloads are only readable by admins", () => {
    const sql = allSql();

    expect(sql).toMatch(/drop\s+policy\s+if\s+exists\s+email_retries_read_org\s+on\s+public\.email_retries/i);
    expect(sql).toMatch(/create\s+policy\s+"email_retries_read_admin"\s+on\s+public\.email_retries/i);
    expect(sql).toMatch(/p\.supabase_user_id\s*=\s*public\.current_supabase_user_id\(\)/i);
    expect(sql).toMatch(/p\.role\s+in\s+\('admin',\s*'super_admin'\)/i);
  });

  /**
   * Everything above audits `supabase/migrations/` — the one path that reaches production.
   * This guards the audit's own blind spot (PLA-981).
   *
   * `drizzle.config.ts` sets `out: "./packages/db/src/schema"`, so drizzle-kit treats that
   * directory as a migration folder: `drizzle-kit migrate` reads `meta/_journal.json` and
   * applies the `.sql` files it names. A baseline committed there is therefore directly
   * applicable, bypasses `supabase/migrations` entirely, and is invisible to every check above.
   *
   * That is not hypothetical. The deleted `0000_medical_susan_delgado.sql` sat there for four
   * months carrying 210 policies from the March 2026 schema — eight of them `USING (auth.uid()
   * IS NOT NULL)`, no tenancy check at all — with zero name overlap against the 153 policies
   * production actually runs. `scripts/setup-local.sh` reached it through a
   * `|| pnpm drizzle-kit migrate` fallback.
   *
   * Regenerating the schema is still fine: `db:pull` rewrites `schema.ts` (the live ORM schema,
   * and the only artifact `drizzle-kit push` reads) and incidentally re-emits these migration
   * files. `.gitignore` keeps the re-emitted copies out of the repo; this test is what fails if
   * one is force-added anyway. It reads the git index rather than the working tree so a
   * developer's local regenerated copy never turns their test run red.
   */
  it("no drizzle-generated migration artifacts are committed under the drizzle out directory", () => {
    // resolveMigrationsDir() returns <root>/supabase/migrations — two levels down from the root.
    const repoRoot = dirname(dirname(resolveMigrationsDir()));
    const tracked = execFileSync("git", ["ls-files", "-z", "--", "packages/db/src/schema"], {
      cwd: repoRoot,
      encoding: "utf8",
    })
      .split("\0")
      .filter(Boolean);

    // A pathspec that matches nothing would make this test vacuously green.
    expect(tracked.length, "git ls-files matched nothing — pathspec or repoRoot is wrong").toBeGreaterThan(0);

    // schema.ts / relations.ts / citext.ts / tsvector.ts are the live ORM schema and belong here.
    // Anything drizzle-kit can *apply* does not.
    const applicable = tracked.filter((f) => f.endsWith(".sql") || f.includes("/schema/meta/"));

    expect(
      applicable,
      "drizzle-kit migrate applies these directly, skipping supabase/migrations and this audit — " +
        "delete them and let .gitignore keep regenerated copies untracked",
    ).toEqual([]);
  });
});
