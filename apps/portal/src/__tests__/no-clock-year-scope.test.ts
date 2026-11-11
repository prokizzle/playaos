import { describe, expect, it } from "vitest";

import { type AllowlistEntry, countCampYearFilters, scanSource, type Violation } from "./no-clock-year-scope-rules";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.26 (ADR-132): portal app code scopes reads and writes by the request's event or
 * configured camp year, never by the server clock. Scans apps/portal/src/app/** (not tests) for:
 *
 * 1. clock-year: a direct `new Date().getFullYear()` / `new Date(Date.now()).getFullYear()` call,
 *    or the `getUTCFullYear` form. Direct calls only: a year read from a saved `Date`
 *    (`const now = new Date(); now.getFullYear()`) is not matched, because that shape also builds
 *    today's date string, and telling the two apart needs data flow this scan does not do.
 * 2. camp-year-filter: a Drizzle comparison on `memberCampYears.year` whose year is not the
 *    rendered scope's. Accepted shapes, and only these:
 *    - `scope.year` (any `…scope` / `…Scope` object, `?.` allowed);
 *    - an identifier the enclosing function assigned from one (`const year = scope.year`,
 *      `const { year } = scope`);
 *    - a parameter of an enclosing named function whose name contains "annual" (case-insensitive),
 *      the annual branch of a scope (`loadAnnualRows(orgId, year)`).
 *    A binding written again before the filter (`year = 2027`, `year++`) fails. Every argument
 *    after the column is checked, so both bounds of a `between`.
 *    A raw `sql` template comparing `${memberCampYears.year}` (`=`, `!=`, `<>`, `IN`, `NOT IN`,
 *    `BETWEEN`, `NOT BETWEEN`, …) always needs an allowlist row.
 *
 * It is a syntactic guard over tokens, not data-flow analysis; no-clock-year-scope-rules.ts lists
 * what it deliberately does not catch.
 *
 * Anything else needs an ALLOWLIST row with an ADR-132 reason. A row that matches nothing fails,
 * so the list cannot rot. Active-year import ratcheting is owned by src/__tests__/
 * legacy-camp-year-authority.test.ts; this test does not duplicate it.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../../../..");
const APP_ROOT = resolve(__dirname, "../app");

const ALLOWLIST: readonly AllowlistEntry[] = [
  {
    path: "apps/portal/src/app/admin/bookkeeping/components/start-camp-year-button.tsx",
    rule: "clock-year",
    reason: "ADR-132 annual-only: proposes the next camp year to create; it creates the year and scopes no read.",
  },
  {
    path: "apps/portal/src/app/admin/bookkeeping/export-actions.ts",
    rule: "camp-year-filter",
    reason: "ADR-132 annual-only: the year-end bookkeeping export reads the camp year the admin chose to export.",
  },
  {
    path: "apps/portal/src/app/admin/payments/actions.ts",
    rule: "clock-year",
    reason:
      "ADR-132 not applicable: Monarch CSV export defaults to the calendar year of payment_date, not a camp-year or event scope.",
  },
];

/**
 * The annual branches the 11.2 consumer beads added, each reading the rendered scope's year. They
 * must keep passing: a change to the rule that misreads one fails here, loudly.
 */
const SCOPED_ANNUAL_READERS: readonly string[] = [
  "apps/portal/src/app/admin/calendar/actions.ts",
  "apps/portal/src/app/admin/dashboard/dashboard-queries.ts",
  "apps/portal/src/app/admin/headcounts/[date]/page.tsx",
  "apps/portal/src/app/admin/headcounts/arrivals/page.tsx",
  "apps/portal/src/app/admin/headcounts/dietary/page.tsx",
  "apps/portal/src/app/admin/logistics/logistics-data.ts",
  "apps/portal/src/app/admin/roster/build-week/page.tsx",
  "apps/portal/src/app/admin/roster/strike-crew/page.tsx",
  "apps/portal/src/app/admin/tickets/ticket-rows.ts",
  "apps/portal/src/app/admin/vehicle-passes/vehicle-pass-rows.ts",
  "apps/portal/src/app/api/admin/members/member-list-scope.ts",
  "apps/portal/src/app/api/member/directory/route.ts",
  "apps/portal/src/app/api/member/shifts/route.ts",
  "apps/portal/src/app/member/pay-dues/queries.ts",
];

const IS_TEST = /(\.test|\.spec)\.tsx?$|\/__tests__\//;

function appFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return appFiles(full);
    return /\.tsx?$/.test(entry.name) && !IS_TEST.test(full) ? [full] : [];
  });
}

const repoPath = (full: string) => relative(REPO_ROOT, full).split("\\").join("/");
const FILES = appFiles(APP_ROOT).map((full) => ({ path: repoPath(full), source: readFileSync(full, "utf8") }));
const ALL_VIOLATIONS = FILES.flatMap((file) => scanSource(file.path, file.source));

const allowedBy = (violation: Violation) =>
  ALLOWLIST.find((entry) => entry.path === violation.path && entry.rule === violation.rule);
const describeViolation = (v: Violation) => `${v.path}:${v.line} [${v.rule}] ${v.text}`;

describe("no clock year or non-scope camp-year filter in portal app code (playa-0i3qp.11.2.26)", () => {
  it("scans the app tree", () => {
    expect(FILES.length).toBeGreaterThan(100);
  });

  it("finds no violation outside the allowlist", () => {
    expect(ALL_VIOLATIONS.filter((v) => !allowedBy(v)).map(describeViolation)).toEqual([]);
  });

  it("has no allowlist row that matches nothing", () => {
    const stale = ALLOWLIST.filter((entry) => !ALL_VIOLATIONS.some((v) => allowedBy(v) === entry));
    expect(stale.map((entry) => `${entry.path} [${entry.rule}]`)).toEqual([]);
  });

  it("gives every allowlist row an ADR-132 reason", () => {
    expect(ALLOWLIST.filter((entry) => !/^ADR-132 \S.{20,}/.test(entry.reason)).map((e) => e.path)).toEqual([]);
  });

  it.each(SCOPED_ANNUAL_READERS)("reads %s's camp-year filters as scope years", (path) => {
    const file = FILES.find((f) => f.path === path);
    expect(file, `${path} is gone: drop it from SCOPED_ANNUAL_READERS`).toBeDefined();
    expect(countCampYearFilters(file?.source ?? "")).toBeGreaterThan(0);
    expect(scanSource(path, file?.source ?? "").map(describeViolation)).toEqual([]);
  });
});

describe("no-clock-year-scope rules", () => {
  const ADMIN_FILE = "apps/portal/src/app/admin/example/page.tsx";

  it.each([
    "const y = new Date().getFullYear();",
    "const y = new Date(Date.now()).getFullYear();",
    "const y = new Date().getUTCFullYear();",
  ])("fails on %s with the file path", (line) => {
    expect(scanSource(ADMIN_FILE, `export async function Page() {\n  ${line}\n}`)).toEqual([
      expect.objectContaining({ path: ADMIN_FILE, line: 2, rule: "clock-year" }),
    ]);
  });

  it("ignores a clock year in a comment and a year read from a saved Date", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text fed to the scanner, not a template
    const source = "// new Date().getFullYear()\nconst now = new Date();\nconst today = `${now.getFullYear()}`;";
    expect(scanSource(ADMIN_FILE, source)).toEqual([]);
  });

  const filterIn = (fn: string, params: string, prelude: string, arg: string) =>
    `async function ${fn}(${params}) {\n  ${prelude}\n  return db.select().where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, ${arg})));\n}`;

  it.each([
    ["a clock year", filterIn("loadRows", "orgId: string", "", "new Date().getFullYear()")],
    ["getActiveYear()", filterIn("loadRows", "orgId: string", "", "(await getActiveYear(orgId)).year")],
    [
      "getPlanningYear()",
      filterIn("loadRows", "orgId: string", "const year = (await getPlanningYear(orgId)).year;", "year"),
    ],
    ["a year parameter of a non-annual function", filterIn("loadRows", "orgId: string, year: number", "", "year")],
    ["a literal year", filterIn("loadAnnualRows", "orgId: string", "", "2026")],
    [
      "a year computed from scope.year",
      filterIn("loadRows", "orgId: string, scope: Scope", "const year = scope.year + 1;", "year"),
    ],
    [
      "a different property destructured as year",
      filterIn("loadRows", "orgId: string, scope: Scope", "const { unrelatedYear: year } = scope;", "year"),
    ],
    [
      "a destructured year with a default",
      filterIn("loadRows", "orgId: string, scope: Scope", "const { year = 2026 } = scope;", "year"),
    ],
    [
      "a local year that shadows the annual parameter",
      filterIn(
        "loadAnnualRows",
        "orgId: string, year: number",
        "const year = await loadConfiguredYear(orgId);",
        "year",
      ),
    ],
    [
      "a year parameter of a non-annual arrow with an expression body",
      "const loadRows = (orgId: string, year: number) =>\n  db.select().where(eq(memberCampYears.year, year));",
    ],
    [
      "a non-scope upper bound of a between",
      "async function loadRows(scope: Scope) {\n  return db.select().where(between(memberCampYears.year, scope.year, 2030));\n}",
    ],
    [
      "a reassigned alias of scope.year",
      filterIn("loadRows", "orgId: string, scope: Scope", "let year = scope.year;\n  year = 2027;", "year"),
    ],
    [
      "an alias of scope.year bumped with a compound assignment",
      filterIn("loadRows", "orgId: string, scope: Scope", "let year = scope.year;\n  year += 1;", "year"),
    ],
    [
      "a reassigned annual-loader parameter",
      filterIn("loadAnnualRows", "orgId: string, year: number", "year = await loadConfiguredYear(orgId);", "year"),
    ],
    [
      "an annual-loader parameter incremented",
      filterIn("loadAnnualRows", "orgId: string, year: number", "year++;", "year"),
    ],
    [
      "an annual-loader parameter reassigned inside a closure",
      filterIn("loadAnnualRows", "orgId: string, year: number", "const bump = () => {\n    year = 2027;\n  };", "year"),
    ],
    [
      "the year parameter of a nested annual function that ended before the filter",
      `async function loadRows(orgId: string) {\n  function loadAnnualRows(year: number) {\n    return year;\n  }\n  return db.select().where(eq(memberCampYears.year, year));\n}`,
    ],
  ])("fails when %s reaches the filter, with the file path", (_label, source) => {
    expect(scanSource(ADMIN_FILE, source).filter((v) => v.rule === "camp-year-filter")).toEqual([
      expect.objectContaining({ path: ADMIN_FILE, rule: "camp-year-filter" }),
    ]);
  });

  it.each([
    ["scope.year", filterIn("loadRows", "orgId: string, scope: Scope", "", "scope.year")],
    [
      "a year assigned from scope.year",
      filterIn("loadRows", "orgId: string, scope: Scope", "const year = scope.year;", "year"),
    ],
    [
      "a year destructured from the scope",
      filterIn("loadRows", "orgId: string, scope: Scope", "const { year } = scope;", "year"),
    ],
    ["a year parameter of an annual loader", filterIn("loadAnnualRows", "orgId: string, year: number", "", "year")],
    [
      "an annual parameter after a parenthesized initializer",
      filterIn("loadAnnualRows", "orgId: string, year: number", "const rows = (await fetchRows(orgId));", "year"),
    ],
    [
      "an annual parameter after a nested function that already ended",
      filterIn(
        "loadAnnualRows",
        "orgId: string, year: number",
        "const pick = (rows: Row[]) => {\n    return rows[0];\n  };",
        "year",
      ),
    ],
    [
      "an annual parameter used inside a callback",
      "async function loadAnnualRows(orgId: string, year: number) {\n  return dbRls.rls(token, async (tx) => tx.select().where(eq(memberCampYears.year, year)));\n}",
    ],
    [
      "an annual parameter after a template literal containing function",
      filterIn(
        "loadAnnualRows",
        "orgId: string, year: number",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: source text fed to the scanner, not a template
        "const label = `function ${orgId}(year) {`;",
        "year",
      ),
    ],
    [
      "an annual parameter after a comment containing an arrow",
      filterIn("loadAnnualRows", "orgId: string, year: number", "// rows => (year) => { the old shape }", "year"),
    ],
    [
      "a year parameter of an annual arrow with an expression body",
      "const loadAnnualRows = (orgId: string, year: number): Promise<Row[]> =>\n  db.select().where(eq(memberCampYears.year, year));",
    ],
    [
      "both bounds of a between from the scope",
      "async function loadRows(scope: Scope) {\n  return db.select().where(between(memberCampYears.year, scope.year, scope.year));\n}",
    ],
    [
      "a property write that only shares the name",
      filterIn("loadAnnualRows", "orgId: string, year: number", "row.year = 2027;", "year"),
    ],
    [
      "an equality test against the parameter",
      filterIn("loadAnnualRows", "orgId: string, year: number", "if (year === 2027) log(year);", "year"),
    ],
  ])("accepts %s", (_label, source) => {
    expect(scanSource(ADMIN_FILE, source)).toEqual([]);
  });

  it.each([
    "= 2026",
    "!= 2026",
    "<> 2026",
    "IN (2026)",
    "NOT IN (2026)",
    "not between 2025 and 2027",
    "BETWEEN 2025 AND 2027",
  ])("fails on a raw sql `memberCampYears.year %s` comparison", (comparison) => {
    expect(scanSource(ADMIN_FILE, `sql\`\${memberCampYears.year} ${comparison}\``)).toEqual([
      expect.objectContaining({ path: ADMIN_FILE, rule: "camp-year-filter" }),
    ]);
  });

  it("ignores a raw sql template that only selects memberCampYears.year", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text fed to the scanner, not a template
    expect(scanSource(ADMIN_FILE, "sql`${memberCampYears.year} AS year`")).toEqual([]);
  });
});
