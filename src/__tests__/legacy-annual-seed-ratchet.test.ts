// @vitest-environment node

import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/**
 * Ratchet for the legacy annual write guard's fixtures (playa-0i3qp.11.5.10).
 *
 * Every direct write an integration test makes to `member_camp_years` or `camp_years` must sit
 * inside a `withLegacyAnnualSeed(...)` callback (`@playa-os/db/testing/legacy-annual-seed`). The
 * guard logs, and after merge 2 rejects, any unflagged write; a fixture that writes unflagged
 * either fails under REJECT or hides among the audit rows a real unflagged writer would leave.
 *
 * A write is SQL text (template or string) containing `INSERT INTO` / `UPDATE` / `DELETE FROM`
 * on either table, or a Drizzle `.insert` / `.update` / `.delete` on `memberCampYears` /
 * `campYears`. It counts as flagged only inside a function passed to a call of the helper, and
 * only in a file that imports the helper, so a local look-alike cannot satisfy it.
 *
 * Writes through a SQL function (`rollover_year_into_event`, ...) are not visible here; the guard,
 * in REJECT mode since merge 2, fails any unflagged one under `pnpm test:rls`.
 *
 * It also keeps the flag itself confined, in every non-test source file (anything but
 * `*.test.ts(x)`, `__tests__/`, `__mocks__/`, `test/` setup dirs and `vitest.setup.*`):
 *  - nothing imports the test helper, so production code cannot borrow it;
 *  - `flagLegacyMirrorWrite` is called only from the sanctioned writers in SANCTIONED_FLAG_CALLERS;
 *  - the setting name `playaos.legacy_mirror` appears as a literal only where it is defined, so
 *    no one sets the GUC by hand.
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
const SCAN_ROOTS = ["apps", "packages", "services", "src"] as const;
const EXCLUDED_DIRS = new Set(["node_modules", "dist", ".next", ".turbo", "coverage"]);
const EXCLUDED_PATHS = new Set(["apps/wafflecamp"]);
const HELPER = "withLegacyAnnualSeed";
const HELPER_MODULES = new Set([
  "@playa-os/db/testing/legacy-annual-seed",
  "../testing/legacy-annual-seed",
  "./testing/legacy-annual-seed",
]);

const SOURCE_ROOTS = [...SCAN_ROOTS, "scripts"] as const;
const SETTING = "playaos.legacy_mirror";
const SETTING_DEFINED_IN = "packages/db/src/legacy-mirror.ts";
const FLAG = "flagLegacyMirrorWrite";
/** The sanctioned legacy annual writers (playa-0i3qp.11.5.10 merge 1). Adding one is a review decision. */
const SANCTIONED_FLAG_CALLERS = new Set([
  "apps/platform/src/lib/migration-execute.ts",
  "packages/portal-data/src/members/accounts-merge.ts",
  "packages/portal-data/src/members/delete-account.ts",
  "packages/portal-data/src/participation/write.ts",
  "packages/portal-data/src/settings/camp-year-lifecycle.ts",
]);

/** Files that write unflagged on purpose. Each needs its reason. */
const ALLOWED_UNFLAGGED = new Map<string, string>([
  [
    "packages/db/src/__tests__/legacy-annual-write-guard.integration.test.ts",
    "tests the guard itself: its unflagged writes are the cases under test, inside one rolled-back transaction",
  ],
]);

const SQL_WRITE =
  /\b(?:insert\s+into|update|delete\s+from)\s+(?:"?public"?\.)?"?(?:member_camp_years|camp_years)"?(?![\w])/i;
const DRIZZLE_TABLES = new Set(["memberCampYears", "campYears"]);
const WRITE_METHODS = new Set(["insert", "update", "delete"]);

interface AstNode {
  readonly type: string;
  readonly start?: number;
  readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is AstNode =>
  typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

function walk(node: AstNode, visit: (node: AstNode, ancestors: readonly AstNode[]) => void, ancestors: AstNode[] = []) {
  visit(node, ancestors);
  ancestors.push(node);
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) walk(child, visit, ancestors);
    }
  }
  ancestors.pop();
}

const isFunction = (node: AstNode | undefined) =>
  node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression";

const tableName = (node: unknown): string | undefined => {
  if (!isNode(node)) return undefined;
  if (node.type === "Identifier") return node.name as string;
  if (node.type === "MemberExpression") return tableName(node.property);
  return undefined;
};

function isWrite(node: AstNode): boolean {
  if (node.type === "TemplateLiteral") {
    const text = (node.quasis as AstNode[]).map((q) => (q.value as { raw: string }).raw).join(" ");
    return SQL_WRITE.test(text);
  }
  if (node.type === "Literal" && typeof node.value === "string") return SQL_WRITE.test(node.value);
  if (node.type === "CallExpression" && isNode(node.callee) && node.callee.type === "MemberExpression") {
    const method = tableName(node.callee.property);
    const args = node.arguments as unknown[];
    return !!method && WRITE_METHODS.has(method) && DRIZZLE_TABLES.has(tableName(args[0]) ?? "");
  }
  return false;
}

/** True when some ancestor is a function passed as an argument to `withLegacyAnnualSeed(...)`. */
function insideHelper(ancestors: readonly AstNode[]): boolean {
  for (let i = ancestors.length - 1; i > 0; i -= 1) {
    const fn = ancestors[i];
    const call = ancestors[i - 1];
    if (!isFunction(fn) || call?.type !== "CallExpression") continue;
    if (tableName(call.callee) === HELPER && (call.arguments as unknown[]).includes(fn)) return true;
  }
  return false;
}

function importsHelper(program: AstNode): boolean {
  return (program.body as AstNode[]).some(
    (node) =>
      node.type === "ImportDeclaration" &&
      HELPER_MODULES.has((node.source as { value: string }).value) &&
      (node.specifiers as AstNode[]).some((s) => tableName(s.imported) === HELPER),
  );
}

/** Line numbers of unflagged writes in one file's source. */
function unflaggedWrites(text: string): number[] {
  const program = parseAst(text, { lang: "ts" } as Parameters<typeof parseAst>[1]) as unknown as AstNode;
  const helperImported = importsHelper(program);
  const lines: number[] = [];
  walk(program, (node, ancestors) => {
    if (!isWrite(node)) return;
    if (helperImported && insideHelper(ancestors)) return;
    lines.push(text.slice(0, node.start ?? 0).split("\n").length);
  });
  return lines;
}

const isTestPath = (path: string) =>
  /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path) ||
  /(?:^|\/)(?:__tests__|__mocks__|test)\//.test(path) ||
  /(?:^|\/)vitest\.setup\.[cm]?[jt]sx?$/.test(path);

interface SourceViolations {
  helperImports: number[];
  flagCalls: number[];
  settingLiterals: number[];
}

/** Lines in one non-test source file that import the helper, call the flag, or spell the setting. */
function sourceViolations(text: string, lang: "ts" | "tsx"): SourceViolations {
  const found: SourceViolations = { helperImports: [], flagCalls: [], settingLiterals: [] };
  const program = parseAst(text, { lang } as Parameters<typeof parseAst>[1]) as unknown as AstNode;
  const line = (node: AstNode) => text.slice(0, node.start ?? 0).split("\n").length;
  const fromHelper = (source: unknown) =>
    isNode(source) && typeof source.value === "string" && source.value.endsWith("testing/legacy-annual-seed");
  walk(program, (node) => {
    const importing = ["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration", "ImportExpression"];
    if (importing.includes(node.type) && fromHelper(node.source)) found.helperImports.push(line(node));
    if (node.type === "CallExpression" && tableName(node.callee) === FLAG) found.flagCalls.push(line(node));
    const literal =
      node.type === "Literal" && typeof node.value === "string"
        ? node.value
        : node.type === "TemplateLiteral"
          ? (node.quasis as AstNode[]).map((q) => (q.value as { raw: string }).raw).join("")
          : "";
    if (literal.includes(SETTING)) found.settingLiterals.push(line(node));
  });
  return found;
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const repoPath = relative(ROOT, path).split(sep).join("/");
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.has(entry.name) && !EXCLUDED_PATHS.has(repoPath)) sourceFiles(path, out);
    } else if (/\.(?:[cm]?ts|tsx|mjs)$/.test(entry.name) && !entry.name.endsWith(".d.ts") && !isTestPath(repoPath)) {
      out.push(repoPath);
    }
  }
  return out;
}

function integrationTests(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const repoPath = relative(ROOT, path).split(sep).join("/");
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.has(entry.name) && !EXCLUDED_PATHS.has(repoPath)) integrationTests(path, out);
    } else if (entry.name.endsWith(".integration.test.ts")) {
      out.push(repoPath);
    }
  }
  return out;
}

describe("legacy annual seed ratchet", () => {
  const files = SCAN_ROOTS.flatMap((root) => integrationTests(join(ROOT, root))).sort();

  it("finds the integration suites", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("writes member_camp_years and camp_years only through withLegacyAnnualSeed", () => {
    const offenders = files
      .filter((file) => !ALLOWED_UNFLAGGED.has(file))
      .flatMap((file) => unflaggedWrites(readFileSync(join(ROOT, file), "utf8")).map((line) => `${file}:${line}`));
    expect(offenders).toEqual([]);
  });

  it("keeps every allowlist entry live", () => {
    for (const file of ALLOWED_UNFLAGGED.keys()) {
      expect(existsSync(join(ROOT, file)), file).toBe(true);
      expect(unflaggedWrites(readFileSync(join(ROOT, file), "utf8")).length, file).toBeGreaterThan(0);
    }
  });
});

describe("legacy mirror flag confinement", () => {
  // Only files that mention a watched name are parsed; the rest cannot violate.
  const sources = SOURCE_ROOTS.flatMap((root) => sourceFiles(join(ROOT, root)))
    .map((file) => ({ file, text: readFileSync(join(ROOT, file), "utf8") }))
    .filter(({ text }) => text.includes("legacy-annual-seed") || text.includes(FLAG) || text.includes(SETTING))
    .map(({ file, text }) => ({ file, found: sourceViolations(text, file.endsWith(".tsx") ? "tsx" : "ts") }));
  const report = (pick: (found: SourceViolations) => number[], allowed: (file: string) => boolean) =>
    sources.flatMap(({ file, found }) => (allowed(file) ? [] : pick(found).map((line) => `${file}:${line}`)));

  it("lets no non-test source import the test helper", () => {
    expect(
      report(
        (found) => found.helperImports,
        () => false,
      ),
    ).toEqual([]);
  });

  it("calls flagLegacyMirrorWrite only from the sanctioned writers", () => {
    expect(
      report(
        (found) => found.flagCalls,
        (file) => SANCTIONED_FLAG_CALLERS.has(file),
      ),
    ).toEqual([]);
  });

  it("keeps every sanctioned writer calling flagLegacyMirrorWrite", () => {
    const callers = sources.filter(({ found }) => found.flagCalls.length > 0).map(({ file }) => file);
    expect(callers.filter((file) => SANCTIONED_FLAG_CALLERS.has(file)).sort()).toEqual([...SANCTIONED_FLAG_CALLERS]);
  });

  it("spells the setting name only where it is defined", () => {
    expect(
      report(
        (found) => found.settingLiterals,
        (file) => file === SETTING_DEFINED_IN,
      ),
    ).toEqual([]);
    expect(sources.find(({ file }) => file === SETTING_DEFINED_IN)?.found.settingLiterals.length).toBeGreaterThan(0);
  });
});

describe("sourceViolations", () => {
  it("finds helper imports, flag calls and hand-set settings", () => {
    const src = [
      'import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";',
      'export * from "../testing/legacy-annual-seed";',
      'const lazy = await import("@playa-os/db/testing/legacy-annual-seed");',
      "await flagLegacyMirrorWrite(tx);",
      "await db.flagLegacyMirrorWrite(tx);",
      "await tx.execute(sql`SELECT set_config('playaos.legacy_mirror', 'on', true)`);",
      'const name = "playaos.legacy_mirror";',
    ].join("\n");
    expect(sourceViolations(src, "ts")).toEqual({
      helperImports: [1, 2, 3],
      flagCalls: [4, 5],
      settingLiterals: [6, 7],
    });
  });

  it("ignores comments, type-free mentions and other modules", () => {
    const src = [
      "// flagLegacyMirrorWrite(tx); playaos.legacy_mirror",
      'import { flagLegacyMirrorWrite } from "@playa-os/db";',
      'import { seed } from "./testing/other-seed";',
      "const ref = flagLegacyMirrorWrite;",
    ].join("\n");
    expect(sourceViolations(src, "ts")).toEqual({ helperImports: [], flagCalls: [], settingLiterals: [] });
  });

  it("treats test files and setup dirs as tests", () => {
    expect(isTestPath("packages/db/src/foo.integration.test.ts")).toBe(true);
    expect(isTestPath("apps/portal/src/x.test.tsx")).toBe(true);
    expect(isTestPath("packages/db/src/__tests__/helper.ts")).toBe(true);
    expect(isTestPath("packages/db/src/test/setup.ts")).toBe(true);
    expect(isTestPath("apps/wafflecamp-mobile/vitest.setup.ts")).toBe(true);
    expect(isTestPath("packages/db/src/testing/legacy-annual-seed.ts")).toBe(false);
    expect(isTestPath("packages/portal-data/src/participation/write.ts")).toBe(false);
  });
});

describe("unflaggedWrites", () => {
  const imported = `import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";`;

  it("flags SQL and Drizzle writes outside the helper", () => {
    const src = [
      imported,
      "await sql`INSERT INTO public.member_camp_years (id) VALUES (1)`;",
      'await sql.unsafe("delete from camp_years");',
      "await tx`\n  UPDATE camp_years SET status = 'x'`;",
      "await db.insert(schema.memberCampYears).values({});",
      "await db.update(campYears).set({});",
    ].join("\n");
    expect(unflaggedWrites(src)).toEqual([2, 3, 4, 6, 7]);
  });

  it("accepts writes inside a helper callback, nested or not", () => {
    const src = [
      imported,
      "await withLegacyAnnualSeed(sql, async (tx) => {",
      "  await tx`INSERT INTO camp_years (year) VALUES (1)`;",
      "  await Promise.all([1].map(async () => tx`DELETE FROM member_camp_years`));",
      "});",
      "await withLegacyAnnualSeed(dbAdmin, (tx) => tx.delete(memberCampYears));",
    ].join("\n");
    expect(unflaggedWrites(src)).toEqual([]);
  });

  it("ignores reads, other tables, comments and look-alike names", () => {
    const src = [
      imported,
      "// INSERT INTO camp_years",
      "await sql`SELECT * FROM member_camp_years`;",
      "await sql`INSERT INTO camp_years_extra (x) VALUES (1)`;",
      "await sql`UPDATE event_participation SET camp_years = 1`;",
      "await db.insert(events).values({});",
    ].join("\n");
    expect(unflaggedWrites(src)).toEqual([]);
  });

  it("does not trust a helper of the same name that is not imported", () => {
    const src = [
      "const withLegacyAnnualSeed = (c: unknown, f: () => unknown) => f();",
      "await withLegacyAnnualSeed(sql, async () => sql`INSERT INTO camp_years (year) VALUES (1)`);",
    ].join("\n");
    expect(unflaggedWrites(src)).toEqual([2]);
  });

  it("does not count a write passed as a non-function argument", () => {
    const src = [imported, "await withLegacyAnnualSeed(sql`DELETE FROM camp_years`, async () => {});"].join("\n");
    expect(unflaggedWrites(src)).toEqual([2]);
  });
});
