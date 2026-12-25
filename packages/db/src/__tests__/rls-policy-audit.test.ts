/**
 * RLS Policy Audit (PLA-341)
 *
 * Static analysis of every migration SQL file. Verifies:
 * 1. Every public tenant-scoped table has RLS enabled
 * 2. Every RLS-enabled table has at least one policy
 * 3. Policies reference `current_org_id()` or `current_supabase_user_id()` (org/user-scoped)
 *    or are explicitly known public-access / admin-gated patterns
 * 4. Tables with secret columns are NOT exposed via broad SELECT policies
 *
 * Runs in CI without a database — reads migration files from disk only.
 */

import { describe, expect, it } from "vitest";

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

function readAllMigrations(): Map<string, string> {
  const dir = resolveMigrationsDir();
  const files = readdirSync(dir).filter((f: string) => f.endsWith(".sql"));
  const result = new Map<string, string>();
  for (const file of files) {
    result.set(file, readFileSync(resolve(dir, file), "utf8"));
  }
  return result;
}

/** Concatenate all migration SQL into one blob for cross-migration search. */
function allSql(): string {
  let sql = "";
  for (const content of readAllMigrations().values()) sql += `${content}\n`;
  return sql;
}

/** All CREATE TABLE statements in the public schema. Returns table → migration file. */
function findPublicTables(migrations: Map<string, string>): Map<string, string> {
  const tables = new Map<string, string>();
  for (const [file, sql] of migrations) {
    const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\s*\.\s*)?"?(\w+)"?\s*\(/gi;
    let match: RegExpExecArray | null;
    // biome-ignore lint/suspicious/noAssignInExpressions: standard `while ((match = re.exec()))` pattern
    while ((match = re.exec(sql)) !== null) {
      const name = match[1].toLowerCase();
      // Skip schema-migration helper tables and Postgres internal
      if (["schema_migrations", "pg_stat_statements", "pg_stat_statements_info"].includes(name)) continue;
      if (!tables.has(name)) tables.set(name, file);
    }
  }
  return tables;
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
const BROWSER_REACHABLE_ROLES = new Set(["anon", "authenticated", "public"]);

interface SnapshotPolicy {
  name: string;
  cmd: string;
  permissive: string;
  roles: string[];
  using: string | null;
  with_check: string | null;
}

interface SnapshotTable {
  table: string;
  rls_enabled: boolean;
  realtime_published: boolean;
  policies: SnapshotPolicy[];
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
 * Regenerate with `pnpm rls:snapshot`; `scripts/rls-snapshot.mjs --check` fails if it is stale.
 */
function readSnapshot(): SnapshotTable[] {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const candidate = resolve(dir, "supabase/rls-snapshot.json");
    try {
      return JSON.parse(readFileSync(candidate, "utf8")).tables as SnapshotTable[];
    } catch {
      // not here — walk up
    }
    dir = dirname(dir);
  }
  throw new Error("Could not locate supabase/rls-snapshot.json — regenerate with `pnpm rls:snapshot`");
}

// ---- policy classification ----

/** Tables whose policies are explicitly expected to be admin-gated (no broad SELECT). */
const ADMIN_ONLY_TABLES = new Set([
  "api_keys",
  "app_config",
  "givebutter_integrations",
  "org_google_connections",
  "dismissed_duplicates",
  "account_merge_logs",
  "email_logs",
  "email_retries",
  "suppressed_addresses",
  // Waffles import synthesizes one live single-use code per scholarship; members must not list them.
  "discount_codes",
]);

/** Tables intentionally exposed only to bypass-RLS service roles; no policies means deny-all for browser roles. */
const DENY_ALL_TABLES = new Set([
  // Demo fixture manifests are read/written only by the protected seed/reset service role.
  "demo_environment_markers",
  "demo_fixture_manifests",
  // ADR-123: immutable public submission receipts are server-only; runtime tests verify grants.
  "public_application_submission_receipts",
  // ADR-107: receipt access is exclusively through verified member API requests.
  "notification_reads",
  // Global deletion claims are managed only through dbAdmin; browser access stays denied.
  "account_deletions",
  // playa-0i3qp.11.5.10: unflagged legacy annual writes, written by a trigger, read by service_role.
  "legacy_annual_write_audit",
  // playa-0i3qp.11.5.13: the platform import lease; server-only (dbAdmin), every browser grant revoked.
  "migration_runs",
  // ADR-136: per-API-key request counters, written only by the services/api rate limiter through dbAdmin.
  // Same deny-all posture as rate_limits: browser grants revoked, RLS on with no policy.
  "api_key_rate_limits",
  // Payer requests expose personal shelter intentions; API enforces actor + tenant scope.
  "shelter_payer_requests",
  "refund_events",
  "migration_sessions",
  // Sync history exposes our failure modes and whether the BM API key is configured at all.
  // Operational data, not public reference data — service role only (PLA-989 / ADR-063).
  "bm_sync_runs",
  // Semantic vectors and provider health are private operational search data.
  "bm_embeddings",
  "bm_embedding_runs",
  // PLA-998. Both reached exclusively through dbAdmin, so no policy is the correct policy
  // set: circuit-breaker state is infra, and booking tokens are bearer credentials that no
  // browser role should ever read or mint.
  "circuit_breaker_state",
  "interview_booking_tokens",
  // playa-0i3qp.11.116. Votes are written only by voteOnCatalogItem through dbAdmin, which keeps
  // packing_catalog_items.vote_score in step; a browser write would skip the score.
  "packing_catalog_votes",
  // PLA-924. Surfaced once the audit began reading the database instead of migration text.
  // Each is read only through dbAdmin (no dbRls call sites), so deny-all is intentional.
  "organizations", // resolved by host via dbAdmin (portal-auth/org-context, auth-app/branding)
  "org_integrations", // integration config + vault references, admin surfaces only
  "waiver_templates", // no application reader at all today
  "exchange_codes", // auth-app OAuth exchange codes — bearer credentials
  "refresh_tokens", // auth-app refresh tokens — bearer credentials
  "security_events", // append-only audit log, system-managed
  "platform_staff", // platform console roster, dbAdmin-managed
  // PLA-1185. Scheduled-job run ledger: written by services/api through dbAdmin, read by
  // cron_scheduled_job_alerts(). Exposes failure modes and whether the job key is configured.
  "scheduled_job_runs",
  // PLA-1272. OTP challenges: the row holds an otp_code MAC, and a 6-digit code is
  // brute-forceable from it, so no browser role may read it. Read/written only through
  // dbAdmin by the phone-verification domain.
  "phone_verifications",
  // Waffles cutover. Invite delivery receipts (idempotency claims for application emails):
  // written and read only through dbAdmin by the applications workflow domain.
  "application_workflow_deliveries",
  // Waffles cutover. Per-interviewer calendar feed bearer tokens: read and rotated only
  // through dbAdmin by the scheduling domain, so no browser role may read them.
  "profile_calendar_feed_tokens",
]);

/** Tables whose policies CAN be public-access (listings, communities, etc.). */
const PUBLIC_OK_TABLES = new Set([
  "listings",
  "listing_images",
  "listing_replies",
  "listing_flags",
  "communities",
  "page_blocks",
  "public_api_keys",
  // Burning Man reference data (PLA-989 / ADR-063). Already public on burningman.org, and
  // ADR-062 keeps the REST surface serving it unauthenticated. Read-only for browser roles:
  // there are no write policies, and contact PII is withheld by column grant rather than by
  // policy — see bm-reference-rls.integration.test.ts, which proves both at runtime.
  "bm_camps",
  "bm_art",
  "bm_events",
  // Denormalized occurrence rows for mobile (PLA-1183 / ADR-094). Same public reference
  // posture as bm_events: SELECT using(true), no write policies for browser roles.
  "bm_occurrences",
  // Burning Man packing-list base template (20260808201949_packing_template_composition.sql).
  // Public reference data served anonymously via /api/public/packing-list. Read-only: SELECT
  // policy with no write policy. The per-org and per-user hide/override tables have proper
  // org_id/user_id guards.
  "packing_template_items",
]);

/** Tables with NO org-scoping because they're global/shared. */
const GLOBAL_TABLES = new Set(["global_accounts", "rate_limits"]);

/** Tables that are lookup/reference data, not tenant-scoped. */
const LOOKUP_TABLES = new Set(["fee_tiers"]);

/** A policy body contains an org-scoped guard. */
function hasOrgGuard(body: string): boolean {
  // `current_is_org_admin(org_id)` and `current_profile_ids_in_org(org_id)` are org-scoped
  // by construction: the row's own org_id is the argument, so the check cannot match a
  // profile from another camp (ADR-061).
  return (
    /current_org_id\s*\(\)/.test(body) ||
    /current_is_org_admin\s*\(/.test(body) ||
    /current_profile_ids_in_org\s*\(/.test(body)
  );
}

/**
 * A policy body contains a user-scoped guard.
 *
 * `current_profile_ids_in_org()` counts: it is a SECURITY DEFINER resolver that derives entirely
 * from `current_supabase_user_id()` and can only return the calling user's own profile
 * ids (PLA-978). It exists because RLS applies inside a policy's subqueries — a plain
 * `SELECT ... FROM profiles` in a policy is itself filtered by `profiles_select`, which
 * is org-claim-scoped and therefore empty for browser sessions. Recognising the helper
 * keeps this audit honest rather than forcing an exemption entry.
 */
function hasUserGuard(body: string): boolean {
  return (
    /current_supabase_user_id\s*\(\)/.test(body) ||
    /current_profile_ids(_in_org)?\s*\(/.test(body) ||
    // Same rationale: SECURITY DEFINER, derives entirely from the caller's own `sub`, and
    // reports only on the caller's own profile.
    /current_is_org_admin\s*\(/.test(body)
  );
}

/** A policy body contains an admin check (profile role lookup). */
function hasAdminGuard(body: string): boolean {
  return (
    /exists\s*\(\s*select\s+1\s+from\s+(?:public\.)?profiles/i.test(body) ||
    // The canonical admin helper. SECURITY DEFINER, resolves the caller's own profile by
    // (supabase_sub, org) and returns true only for admin/super_admin (or a developer),
    // so it is an admin guard, not merely an org scope.
    /current_is_org_admin\s*\(/.test(body) ||
    /role\s*=\s*'super_admin'/.test(body) ||
    /role\s*=\s*'admin'/.test(body)
  );
}

// ---- the audit ----

/**
 * Known gaps — tables/policies that existed before this audit was written.
 * These are documented tech debt, NOT regressions. New tables added without
 * RLS or policies will still fail the audit.
 */
/**
 * Tables allowed to have RLS disabled. Empty: every public table has RLS enabled.
 *
 * This list used to carry nine entries, three of them marked "core tenant table without RLS".
 * All nine in fact had RLS — the audit simply could not see the migrations that enabled it
 * (PLA-924). Stale suppressions in a security guard read as outstanding debt that does not
 * exist, and hide the debt that does.
 */
const KNOWN_MISSING_RLS = new Set<string>([]);

/** Tables allowed to have RLS on with no policy for a reason other than deny-all. Empty. */
const KNOWN_MISSING_POLICIES = new Set<string>([]);

const KNOWN_UNGATED_POLICIES = new Map<string, string[]>([
  // The Supabase auth-hook policies (`profiles`, `oauth_clients`) are no longer listed here:
  // they are granted to `supabase_auth_admin`, which BROWSER_REACHABLE_ROLES now excludes.
  ["packing_catalog_items", ["packing_catalog_select"]], // TODO: PLA-341 follow-up
]);

describe("RLS policy audit (PLA-341)", () => {
  const snapshot = readSnapshot();
  // Migration text is still used, but only to attribute a table to the file that created it
  // in failure messages. Membership decisions come from the snapshot.
  const declaredIn = findPublicTables(readAllMigrations());

  const publicTables = new Map<string, string>(
    snapshot.map((t) => [t.table, declaredIn.get(t.table) ?? "the database"]),
  );
  const rlsTables = new Set(snapshot.filter((t) => t.rls_enabled).map((t) => t.table));
  const policies = new Map<string, PolicyInfo[]>(
    snapshot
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

  // Table-level assertions
  it("every public tenant table has RLS enabled", () => {
    const skip = new Set([...GLOBAL_TABLES, ...LOOKUP_TABLES, ...KNOWN_MISSING_RLS]);
    const missing = new Set<string>();

    for (const [table, file] of publicTables) {
      if (skip.has(table)) continue;
      if (!rlsTables.has(table)) missing.add(`${table} (from ${file})`);
    }

    if (missing.size > 0) {
      expect.fail(
        `${missing.size} public table(s) missing RLS:\n${[...missing].map((t) => `  - ${t}`).join("\n")}\n\n` +
          `Add: ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;`,
      );
    }
  });

  // Policy existence
  it("every RLS-enabled table has at least one policy", () => {
    const skip = new Set([...GLOBAL_TABLES, ...LOOKUP_TABLES, ...KNOWN_MISSING_POLICIES, ...DENY_ALL_TABLES]);
    const missing = new Set<string>();

    for (const table of rlsTables) {
      if (skip.has(table)) continue;
      const tblPolicies = policies.get(table);
      if (!tblPolicies || tblPolicies.length === 0) missing.add(table);
    }

    if (missing.size > 0) {
      expect.fail(
        `${missing.size} RLS-enabled table(s) have no policies:\n${[...missing].map((t) => `  - ${t}`).join("\n")}\n\n` +
          `Every RLS-enabled table must have at least one CREATE POLICY statement.`,
      );
    }
  });

  // Policy shape: org-scoped
  it("every policy on a tenant table is org-scoped, user-scoped, admin-gated, or public-ok", () => {
    const skip = new Set([...GLOBAL_TABLES, ...LOOKUP_TABLES, ...ADMIN_ONLY_TABLES, ...PUBLIC_OK_TABLES]);
    const unclassified: string[] = [];

    for (const table of rlsTables) {
      if (skip.has(table)) continue;
      const tblPolicies = policies.get(table);
      if (!tblPolicies) continue;

      const knownUngated = KNOWN_UNGATED_POLICIES.get(table) ?? [];
      for (const p of tblPolicies) {
        if (knownUngated.includes(p.name)) continue;
        // Granted only to a system role — no browser can reach it, so tenant scoping is moot.
        if (!p.roles.some((r) => BROWSER_REACHABLE_ROLES.has(r))) continue;
        if (!hasOrgGuard(p.body) && !hasUserGuard(p.body)) {
          unclassified.push(`${table}.${p.name}: no org_id or user_id guard`);
        }
      }
    }

    if (unclassified.length > 0) {
      expect.fail(
        `${unclassified.length} policy(s) on tenant tables missing org/user scope:\n${unclassified.map((u) => `  - ${u}`).join("\n")}`,
      );
    }
  });

  // Admin-only tables: verify they don't have broad SELECT for all authenticated
  it("admin-gated tables do not expose broad SELECT to all authenticated users", () => {
    const violations: string[] = [];

    for (const table of ADMIN_ONLY_TABLES) {
      if (!rlsTables.has(table)) continue;
      const tblPolicies = policies.get(table);
      if (!tblPolicies) continue;

      // A broad SELECT policy would be named "*_select" or be FOR SELECT without admin guard
      for (const p of tblPolicies) {
        if ((p.name.includes("select") || p.body.includes("for select")) && !hasAdminGuard(p.body)) {
          violations.push(`${table}.${p.name}: SELECT policy without admin guard`);
        }
      }
    }

    // api_keys and app_config are the known exceptions: they gate with super_admin role checks
    // that use the inline (auth.jwt() -> 'publicMetadata' ->> 'role') pattern, not hasAdminGuard.
    // Mark them as intentionally gated.
    const knownGated = ["api_keys", "app_config"];
    const relevantViolations = violations.filter((v) => !knownGated.some((t) => v.startsWith(t)));

    if (relevantViolations.length > 0) {
      expect.fail(
        `Admin-gated table(s) with potentially broad SELECT:\n${relevantViolations.map((v) => `  - ${v}`).join("\n")}`,
      );
    }
  });

  // Specific table spot-checks (covers PLA-326 / PLA-477 / PLA-476)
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

  it("marketplace tables have appropriate scoping", () => {
    const marketTables = ["listings", "listing_images", "listing_replies", "listing_flags"];
    for (const table of marketTables) {
      // Some marketplace tables may not have RLS if they're views or system-managed
      if (!rlsTables.has(table)) continue;
      const tblPolicies = policies.get(table);
      expect(tblPolicies?.length, `${table}: must have policies`).toBeGreaterThanOrEqual(1);
    }
  });

  it("packing/community tables have RLS if they contain org-scoped data", () => {
    const scoutTables = ["containers", "personal_items", "packing_catalog_items", "packing_catalog_votes"];
    for (const table of scoutTables) {
      // Some are personal-scoped (user_id), not org-scoped
      if (!rlsTables.has(table)) continue;
      if (KNOWN_MISSING_POLICIES.has(table) || DENY_ALL_TABLES.has(table)) continue;
      const tblPolicies = policies.get(table);
      expect(tblPolicies?.length, `${table}: must have at least one policy`).toBeGreaterThanOrEqual(1);
    }
  });

  // Regression: every new table since the last audit
  it("no orphan tables: every public table has RLS unless explicitly exempted", () => {
    const exempt = new Set([
      ...GLOBAL_TABLES,
      ...LOOKUP_TABLES,
      ...KNOWN_MISSING_RLS,
      // Supabase-managed / system tables
      "schema_migrations",
      "pg_stat_statements",
      "pg_stat_statements_info",
      // non-table objects caught by the CREATE TABLE regex
      "migration_id_map",
    ]);

    const orphanTables: string[] = [];
    for (const [table] of publicTables) {
      if (exempt.has(table)) continue;
      if (!rlsTables.has(table)) {
        orphanTables.push(table);
      }
    }

    if (orphanTables.length > 0) {
      // Fail on new orphan tables — these are regressions, not known gaps.
      expect.fail(
        `New public table(s) without RLS:\n${orphanTables.map((t) => `  - ${t}`).join("\n")}\n\n` +
          `Add: ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;`,
      );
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
    const published = new Set(snapshot.filter((t) => t.realtime_published).map((t) => t.table));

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
