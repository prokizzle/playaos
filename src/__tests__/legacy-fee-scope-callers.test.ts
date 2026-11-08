// @vitest-environment node

import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/**
 * Guard on the legacy unscoped fee path (ADR-132, playa-0i3qp.11.3.17).
 *
 * The fee writer and calculator take an explicit `FeeScope`. A call that leaves it out bills the
 * server clock's year through `legacyUnscopedClockYearScope`, kept only for
 * the POST and PATCH handlers of `apps/portal/src/app/api/member/shelter/route.ts` until .11.2.33 /
 * .11.34 pass a scope. This test fails when any other file or handler makes an unscoped call, or
 * calls the legacy helper itself. A call is attributed to its enclosing exported function.
 *
 * Unscoped means:
 *  - `applyUserFeeAssignment(tx, userId, tierId, discountId, feeType, orgId)` with no 7th argument;
 *  - a scope argument or `scope:` property that is literally `undefined`, `null` or `void 0`;
 *  - `updateUserFees` / `updateMemberFees` with no 5th argument, or one that is not an object
 *    literal with a `scope` property (a spread or a variable cannot be checked, so it counts);
 *  - `calculateMemberFees` with the same rule on its 6th argument.
 *
 * Calls are matched by imported binding, so `import { updateMemberFees as save }` is still caught.
 * Files are parsed to an AST (oxc, via `vitest/node`'s `parseAst`), so comments and strings never
 * match. Test files and `apps/wafflecamp` are excluded.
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
const EXCLUDED_DIRS = new Set(["node_modules", "dist", ".next", ".turbo", "coverage", "__tests__", "__mocks__"]);
const EXCLUDED_PATHS = new Set(["apps/wafflecamp"]);

/**
 * The only handlers allowed on the legacy unscoped path, keyed by file then enclosing exported
 * function. Remove a handler once it passes a scope; the non-vacuous test below insists on it.
 */
const LEGACY_UNSCOPED_CALLERS: Readonly<Record<string, readonly string[]>> = {
  "apps/portal/src/app/api/member/shelter/route.ts": ["POST", "PATCH"],
};

/** The fee modules, which define the legacy helper and fall back to it. */
const FEE_MODULE_FILES: readonly string[] = [
  "packages/portal-data/src/services/fee-assignment-updater.ts",
  "packages/portal-data/src/services/fee-calculator.ts",
  "packages/portal-data/src/services/fee-scope.ts",
];

/** Each fee function and the index of the argument that must carry the scope. */
const SCOPED_ARGUMENT: Readonly<Record<string, { index: number; shape: "value" | "options" }>> = {
  applyUserFeeAssignment: { index: 6, shape: "value" },
  updateUserFees: { index: 4, shape: "options" },
  updateMemberFees: { index: 4, shape: "options" },
  calculateMemberFees: { index: 5, shape: "options" },
};
const LEGACY_HELPER = "legacyUnscopedClockYearScope";
const TRACKED_NAMES = new Set([...Object.keys(SCOPED_ARGUMENT), LEGACY_HELPER]);

interface AstNode {
  readonly type: string;
  readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is AstNode =>
  typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

function walk(node: AstNode, visit: (node: AstNode) => void): void {
  visit(node);
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) walk(child, visit);
    }
  }
}

const nameOf = (node: unknown): string | undefined => {
  if (!isNode(node)) return undefined;
  if (node.type === "Identifier") return node.name as string;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  return undefined;
};

function parseSource(text: string, lang: "ts" | "tsx" = "tsx"): AstNode {
  return parseAst(text, { lang } as Parameters<typeof parseAst>[1]) as unknown as AstNode;
}

/** Local name → fee function name, for every value import of a tracked name. */
function trackedBindings(program: AstNode): Map<string, string> {
  const bindings = new Map<string, string>();
  walk(program, (node) => {
    if (node.type !== "ImportDeclaration" || node.importKind === "type") return;
    for (const specifier of (node.specifiers as AstNode[]) ?? []) {
      if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;
      const imported = nameOf(specifier.imported);
      const local = nameOf(specifier.local);
      if (imported && local && TRACKED_NAMES.has(imported)) bindings.set(local, imported);
    }
  });
  return bindings;
}

/** `undefined`, `null` or `void …`: a value the fee functions replace with the legacy clock year. */
function isNullish(value: unknown): boolean {
  if (!isNode(value)) return false;
  if (value.type === "Identifier") return value.name === "undefined";
  if (value.type === "Literal") return value.value === null;
  return value.type === "UnaryExpression" && value.operator === "void";
}

/**
 * True when the argument is an object literal with a non-spread `scope` property whose value is not
 * literally nullish. A variable or shorthand `scope` is accepted: its value cannot be read statically.
 */
function hasScopeProperty(argument: unknown): boolean {
  if (!isNode(argument) || argument.type !== "ObjectExpression") return false;
  return ((argument.properties as AstNode[]) ?? []).some(
    (property) =>
      property.type === "Property" &&
      !property.computed &&
      nameOf(property.key) === "scope" &&
      !isNullish(property.value),
  );
}

function isUnscoped(name: string, args: readonly unknown[]): boolean {
  if (name === LEGACY_HELPER) return true;
  const rule = SCOPED_ARGUMENT[name];
  if (!rule) return false;
  const argument = args[rule.index];
  if (args.some((arg) => isNode(arg) && arg.type === "SpreadElement")) return true;
  if (argument === undefined) return true;
  return rule.shape === "options" ? !hasScopeProperty(argument) : isNullish(argument);
}

interface FeeCallSite {
  readonly name: string;
  readonly line: number;
  /** Enclosing exported function (`export function X` / `export const X = …`), or null. */
  readonly handler: string | null;
}

interface ExportedRange {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

/** Top-level exported functions and consts, with their source ranges. */
function exportedRanges(program: AstNode): ExportedRange[] {
  return ((program.body as AstNode[]) ?? []).flatMap((statement) => {
    if (statement.type !== "ExportNamedDeclaration" || !isNode(statement.declaration)) return [];
    const declaration = statement.declaration;
    const range = { start: statement.start as number, end: statement.end as number };
    if (declaration.type === "FunctionDeclaration") {
      const name = nameOf(declaration.id);
      return name ? [{ name, ...range }] : [];
    }
    if (declaration.type !== "VariableDeclaration") return [];
    return ((declaration.declarations as AstNode[]) ?? []).flatMap((declarator) => {
      const name = nameOf(declarator.id);
      return name ? [{ name, start: declarator.start as number, end: declarator.end as number }] : [];
    });
  });
}

/** Unscoped fee calls in `text`. Bound names only; `obj.name()` is ignored. */
function unscopedFeeCallSites(text: string, lang: "ts" | "tsx" = "ts"): FeeCallSite[] {
  const program = parseSource(text, lang);
  const bindings = trackedBindings(program);
  if (bindings.size === 0) return [];
  const exported = exportedRanges(program);
  const found: FeeCallSite[] = [];
  walk(program, (node) => {
    if (node.type !== "CallExpression" || !isNode(node.callee) || node.callee.type !== "Identifier") return;
    const name = bindings.get(node.callee.name as string);
    if (!name || !isUnscoped(name, (node.arguments as unknown[]) ?? [])) return;
    const start = node.start as number;
    const line = text.slice(0, start).split("\n").length;
    const handler = exported.find((range) => range.start <= start && start < range.end)?.name ?? null;
    found.push({ name, line, handler });
  });
  return found;
}

/** `name:line` labels, for the classifier fixtures. */
const unscopedFeeCalls = (text: string, lang: "ts" | "tsx" = "ts"): string[] =>
  unscopedFeeCallSites(text, lang).map((site) => `${site.name}:${site.line}`);

/** Calls in `path` that no allowlisted handler covers, as `name:line in handler` labels. */
function offendingCalls(
  path: string,
  sites: readonly FeeCallSite[],
  allowlist: Readonly<Record<string, readonly string[]>> = LEGACY_UNSCOPED_CALLERS,
): string[] {
  const handlers = allowlist[path] ?? [];
  return sites
    .filter((site) => site.handler === null || !handlers.includes(site.handler))
    .map((site) => `${site.name}:${site.line} in ${site.handler ?? "<module>"}`);
}

const toRepoPath = (path: string): string => relative(ROOT, path).split(sep).join("/");

function listSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return EXCLUDED_DIRS.has(entry.name) || EXCLUDED_PATHS.has(toRepoPath(path)) ? [] : listSourceFiles(path);
    }
    if (!/\.(ts|tsx)$/.test(entry.name) || /\.d\.ts$/.test(entry.name)) return [];
    return /\.(test|spec)\.tsx?$/.test(entry.name) ? [] : [path];
  });
}

interface ScannedCaller {
  readonly path: string;
  readonly sites: readonly FeeCallSite[];
}

function scanWorkspace(): readonly ScannedCaller[] {
  return SCAN_ROOTS.flatMap((root) => listSourceFiles(join(ROOT, root)))
    .map((path) => ({ path: toRepoPath(path), text: readFileSync(path, "utf8"), tsx: path.endsWith(".tsx") }))
    .filter((file) => !FEE_MODULE_FILES.includes(file.path))
    .map((file) => ({ path: file.path, sites: unscopedFeeCallSites(file.text, file.tsx ? "tsx" : "ts") }))
    .filter((file) => file.sites.length > 0);
}

describe("unscopedFeeCalls", () => {
  const header = `import { applyUserFeeAssignment, calculateMemberFees, updateMemberFees } from "@playa-os/portal-data/services/fee-calculator";\n`;

  it("flags a writer call without the scope argument", () => {
    // Arrange
    const text = `${header}await applyUserFeeAssignment(tx, user, tier, null, "addon", orgId);`;

    // Act
    const calls = unscopedFeeCalls(text);

    // Assert
    expect(calls).toEqual(["applyUserFeeAssignment:2"]);
  });

  it("accepts a writer call that passes a scope", () => {
    expect(
      unscopedFeeCalls(`${header}await applyUserFeeAssignment(tx, user, tier, null, "addon", orgId, scope);`),
    ).toEqual([]);
  });

  it("flags options without scope, missing options, and options it cannot read", () => {
    // Arrange
    const text = [
      header,
      `await updateMemberFees(user, tier, null, "addon", { orgId });`,
      `await calculateMemberFees(user, "rv", 30, null, undefined);`,
      `await calculateMemberFees(user, "rv", 30, null, undefined, options);`,
      `await updateMemberFees(user, tier, null, "addon", { ...options });`,
    ].join("\n");

    // Act
    const calls = unscopedFeeCalls(text);

    // Assert
    expect(calls).toEqual([
      "updateMemberFees:3",
      "calculateMemberFees:4",
      "calculateMemberFees:5",
      "updateMemberFees:6",
    ]);
  });

  it("accepts options that carry scope, including shorthand", () => {
    // Arrange
    const text = [
      header,
      `await updateMemberFees(user, tier, null, "addon", { orgId, scope });`,
      `await calculateMemberFees(user, "rv", 30, null, undefined, { orgId, scope: { year: 2026 } });`,
    ].join("\n");

    // Act / Assert
    expect(unscopedFeeCalls(text)).toEqual([]);
  });

  it("flags an explicitly nullish scope, which still bills the clock year", () => {
    // Arrange
    const text = [
      header,
      `await applyUserFeeAssignment(tx, user, tier, null, "addon", orgId, undefined);`,
      `await applyUserFeeAssignment(tx, user, tier, null, "addon", orgId, null);`,
      `await applyUserFeeAssignment(tx, user, tier, null, "addon", orgId, void 0);`,
      `await updateMemberFees(user, tier, null, "addon", { orgId, scope: undefined });`,
      `await calculateMemberFees(user, "rv", 30, null, undefined, { orgId, scope: null });`,
    ].join("\n");

    // Act / Assert
    expect(unscopedFeeCalls(text)).toEqual([
      "applyUserFeeAssignment:3",
      "applyUserFeeAssignment:4",
      "applyUserFeeAssignment:5",
      "updateMemberFees:6",
      "calculateMemberFees:7",
    ]);
  });

  it("follows an aliased import and flags a direct call to the legacy helper", () => {
    // Arrange
    const text = [
      `import { updateMemberFees as save } from "@playa-os/portal-data/services/fee-calculator";`,
      `import { legacyUnscopedClockYearScope } from "@playa-os/portal-data/services/fee-scope";`,
      `await save(user, tier, null, "addon", { orgId });`,
      `const scope = legacyUnscopedClockYearScope();`,
    ].join("\n");

    // Act / Assert
    expect(unscopedFeeCalls(text)).toEqual(["updateMemberFees:3", "legacyUnscopedClockYearScope:4"]);
  });

  it("ignores comments, strings, type-only imports and unrelated functions", () => {
    // Arrange
    const text = [
      `import type { updateMemberFees } from "@playa-os/portal-data/services/fee-calculator";`,
      `// updateMemberFees(user, tier, null, "addon", { orgId });`,
      `const s = "calculateMemberFees(user)";`,
      `function calculateMemberFeesLocal() {}`,
      `calculateMemberFeesLocal();`,
    ].join("\n");

    // Act / Assert
    expect(unscopedFeeCalls(text)).toEqual([]);
  });
});

describe("handler attribution", () => {
  const route = "apps/portal/src/app/api/member/shelter/route.ts";
  const text = [
    `import { calculateMemberFees, updateMemberFees } from "@playa-os/portal-data/services/fee-calculator";`,
    `export async function POST() {`,
    `  await calculateMemberFees(user, "rv", 30, null, undefined, { orgId });`,
    `}`,
    `export const DELETE = async () => {`,
    `  await updateMemberFees(user, tier, null, "addon", { orgId });`,
    `};`,
    `await updateMemberFees(user, tier, null, "addon", { orgId });`,
  ].join("\n");

  it("attributes each call to its enclosing exported function", () => {
    // Act
    const handlers = unscopedFeeCallSites(text).map((site) => site.handler);

    // Assert
    expect(handlers).toEqual(["POST", "DELETE", null]);
  });

  it("fails a call from a handler the allowlist does not name, and a module-level call", () => {
    // Act
    const offenders = offendingCalls(route, unscopedFeeCallSites(text));

    // Assert
    expect(offenders).toEqual(["updateMemberFees:6 in DELETE", "updateMemberFees:8 in <module>"]);
  });

  it("fails every call in a file the allowlist does not name", () => {
    // Act
    const offenders = offendingCalls("apps/portal/src/app/other/route.ts", unscopedFeeCallSites(text));

    // Assert
    expect(offenders).toHaveLength(3);
  });
});

describe("legacy unscoped fee path", () => {
  const scanned = scanWorkspace();

  it("is reached only from the allowlisted member shelter route handlers", () => {
    // Act
    const offenders = scanned.flatMap((file) => offendingCalls(file.path, file.sites).map((c) => `${file.path}: ${c}`));

    // Assert
    expect(offenders, "pass an explicit FeeScope; the legacy clock-year path is only for api/member/shelter").toEqual(
      [],
    );
  });

  it.each(
    Object.entries(LEGACY_UNSCOPED_CALLERS).flatMap(([path, handlers]) => handlers.map((handler) => [path, handler])),
  )("finds unscoped calls in %s %s, so the allowlist is not stale", (path, handler) => {
    // Arrange / Act
    const sites = scanned.find((file) => file.path === path)?.sites ?? [];

    // Assert: once this handler passes a scope this fails; then remove it from the allowlist.
    expect(sites.filter((site) => site.handler === handler).length).toBeGreaterThan(0);
  });
});
