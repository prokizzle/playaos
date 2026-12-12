import { describe, expect, it } from "vitest";

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * ADR-135: camps/orgs are provisioned by platform staff only. This guard keeps the closure from
 * eroding silently:
 *  1. exactly one runtime code path inserts into `organizations` (the staff-gated `createOrg`);
 *  2. the browser roles (anon/authenticated) can never regain a write path through PostgREST, i.e.
 *     no migration grants them privileges on `organizations` / `platform_staff` after the lockdown
 *     and the RLS snapshot carries zero policies for both tables.
 */

function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate pnpm-workspace.yaml from ${process.cwd()}`);
}

const ROOT = repoRoot();

/** Runtime insert sites. Seeds, scripts, e2e fixtures and tests are internal and excluded. */
const ALLOWED_INSERT_SITES = ["apps/platform/src/app/orgs/new/actions.ts"];

function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "--", "*.ts", "*.tsx", "*.sql", "*.js", "*.mjs"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\n")
    .filter(Boolean);
}

const INTERNAL = /(^|\/)(scripts|e2e|migrations|__tests__)\/|\.(test|spec|integration\.test)\.[tj]sx?$|\.d\.ts$/;
const INSERT_PATTERNS = [
  /\.insert\(\s*(?:schema\.)?organizations\s*\)/,
  /into\s+(?:public\.)?"?organizations"?\s*[(\s]/i,
  /\.from\(\s*["']organizations["']\s*\)\s*\.(?:insert|upsert)/,
  /rest\/v1\/organizations[^`"']*method:\s*["']POST/,
];

describe("organization creation is staff-only (ADR-135)", () => {
  it("has exactly one runtime insert site, the staff-gated createOrg action", () => {
    const hits = trackedFiles()
      .filter((f) => !INTERNAL.test(f) && !f.startsWith("supabase/migrations/") && existsSync(join(ROOT, f)))
      .filter((f) => {
        const src = readFileSync(join(ROOT, f), "utf8");
        return INSERT_PATTERNS.some((p) => p.test(src));
      });
    expect(hits.sort()).toEqual(ALLOWED_INSERT_SITES);
  });

  it("createOrg checks platform staff before any DB write", () => {
    const src = readFileSync(join(ROOT, ALLOWED_INSERT_SITES[0]), "utf8");
    const gate = src.indexOf("isPlatformStaff(");
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(src.indexOf("dbAdmin."));
    expect(gate).toBeLessThan(src.indexOf("safeParse"));
  });

  it("never grants browser roles privileges on organizations or platform_staff after the lockdown", () => {
    const dir = join(ROOT, "supabase/migrations");
    const lockdown = "20260519194718_pla_528_security_hardening.sql";
    const offenders: string[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql") && f > lockdown)) {
      const sql = readFileSync(join(dir, file), "utf8")
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n");
      const grants = sql.match(/grant\b[^;]*;/gi) ?? [];
      for (const g of grants) {
        if (/\b(anon|authenticated|public)\b/i.test(g) && /\b(organizations|platform_staff)\b/i.test(g)) {
          offenders.push(`${file}: ${g.replace(/\s+/g, " ").slice(0, 120)}`);
        }
        if (/grant\b[^;]*\bon all tables in schema public\b[^;]*\bto\b[^;]*\b(anon|authenticated)\b/i.test(g)) {
          offenders.push(`${file}: ${g.replace(/\s+/g, " ").slice(0, 120)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps organizations and platform_staff RLS-enabled with zero policies in the snapshot", () => {
    const snap = JSON.parse(readFileSync(join(ROOT, "supabase/rls-snapshot.json"), "utf8")) as {
      tables: { table: string; rls_enabled: boolean; policies: unknown[] }[];
    };
    for (const name of ["organizations", "platform_staff"]) {
      const t = snap.tables.find((x) => x.table === name);
      expect(t, name).toBeDefined();
      expect(t?.rls_enabled, name).toBe(true);
      expect(t?.policies, name).toEqual([]);
    }
  });
});
