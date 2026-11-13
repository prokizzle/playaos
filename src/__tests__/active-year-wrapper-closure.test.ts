// @vitest-environment node

import { describe, expect, it } from "vitest";

import { ACTIVE_YEAR_READER_PATHS } from "../../scripts/lib/active-year-readers";
import {
  ACTIVE_YEAR_MODULES,
  type AstNode,
  isModuleSpecifier,
  isNode,
  type LegacyModule,
  nameOf,
  parse,
  parseSource,
  ROOT,
  walk,
} from "./legacy-camp-year-modules";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Closure check over the ADR-132 active-year ratchet (playa-0i3qp.11.5.17). The ratchet counts the
 * importers of the names in ACTIVE_YEAR_MODULES, so a wrapper over one of them hides its own
 * importers unless it is a module name too. This fails every exported function of a reader or
 * module file that reaches an active-year name, directly, through a local helper, an aliased or
 * namespace import, an export list or a default export, unless it is in a module or in
 * NON_DEFAULTING with why its importers need not count.
 */

const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

interface FileBindings {
  /** Top-level functions by local binding name; an anonymous default export is `default`. */
  readonly functions: Map<string, AstNode>;
  /** Public export name -> local binding name. */
  readonly exports: Map<string, string>;
  /** Local names bound to an active-year name by a value import (`import { x as y }`). */
  readonly importedReaders: Set<string>;
  /** Namespace import local name -> the active-year names reachable as its members. */
  readonly namespaces: Map<string, Set<string>>;
  /** Public names re-exported straight from an active-year module (`export { x } from …`, `export *`). */
  readonly reExported: Set<string>;
  /** The file's repo path, to resolve the specifier of a dynamic `import()`. */
  readonly repoPath: string;
}

const activeYearModulesFor = (source: unknown, repoPath: string): LegacyModule[] =>
  isNode(source) ? ACTIVE_YEAR_MODULES.filter((module) => isModuleSpecifier(source.value, repoPath, module)) : [];

const isValue = (node: AstNode, key: "importKind" | "exportKind"): boolean => node[key] !== "type";

function addFunction(bindings: FileBindings, declaration: unknown, fallbackName?: string): string | undefined {
  if (!isNode(declaration)) return undefined;
  if (FUNCTION_TYPES.has(declaration.type)) {
    const name = nameOf(declaration.id) ?? fallbackName;
    if (name) bindings.functions.set(name, declaration);
    return name;
  }
  if (declaration.type !== "VariableDeclaration") return undefined;
  for (const declarator of (declaration.declarations as AstNode[]) ?? []) {
    const name = nameOf(declarator.id);
    // Any initializer, not only a bare function: an alias (`= requireConfiguredCampYear`) or a
    // higher-order wrapper (`= cache(async (id) => …)`) reaches through its expression.
    if (name && isNode(declarator.init)) bindings.functions.set(name, declarator.init);
  }
  return undefined;
}

function declaredNames(declaration: unknown): string[] {
  if (!isNode(declaration)) return [];
  if (declaration.type === "VariableDeclaration") {
    return ((declaration.declarations as AstNode[]) ?? []).flatMap((d) => nameOf(d.id) ?? []);
  }
  return nameOf(declaration.id) ? [nameOf(declaration.id) as string] : [];
}

function addImport(bindings: FileBindings, statement: AstNode, repoPath: string): void {
  const modules = activeYearModulesFor(statement.source, repoPath);
  if (modules.length === 0 || !isValue(statement, "importKind")) return;
  const names = new Set(modules.flatMap((module) => module.names));
  for (const specifier of (statement.specifiers as AstNode[]) ?? []) {
    const local = nameOf(specifier.local);
    if (!local) continue;
    if (specifier.type === "ImportNamespaceSpecifier") bindings.namespaces.set(local, names);
    const imported = specifier.type === "ImportSpecifier" ? nameOf(specifier.imported) : undefined;
    if (imported && names.has(imported) && isValue(specifier, "importKind")) bindings.importedReaders.add(local);
  }
}

function addExportList(bindings: FileBindings, statement: AstNode, repoPath: string): void {
  const fromModules = activeYearModulesFor(statement.source, repoPath);
  const names = new Set(fromModules.flatMap((module) => module.names));
  for (const specifier of (statement.specifiers as AstNode[]) ?? []) {
    const local = nameOf(specifier.local);
    const exported = nameOf(specifier.exported);
    if (!local || !exported || !isValue(specifier, "exportKind")) continue;
    if (!statement.source) bindings.exports.set(exported, local);
    else if (names.has(local)) bindings.reExported.add(exported);
  }
}

/** `export * from …` re-exports every name of the module; `export * as ns from …` re-exports `ns`. */
function addExportAll(bindings: FileBindings, statement: AstNode, repoPath: string): void {
  const modules = activeYearModulesFor(statement.source, repoPath);
  if (modules.length === 0 || !isValue(statement, "exportKind")) return;
  const exported = nameOf(statement.exported);
  if (exported) bindings.reExported.add(exported);
  else for (const name of modules.flatMap((module) => module.names)) bindings.reExported.add(name);
}

function fileBindings(program: AstNode, repoPath: string): FileBindings {
  const bindings: FileBindings = {
    functions: new Map(),
    exports: new Map(),
    importedReaders: new Set(),
    namespaces: new Map(),
    reExported: new Set(),
    repoPath,
  };
  for (const statement of (program.body as AstNode[]) ?? []) {
    if (statement.type === "ImportDeclaration") addImport(bindings, statement, repoPath);
    else if (statement.type === "ExportAllDeclaration") addExportAll(bindings, statement, repoPath);
    else if (statement.type === "ExportNamedDeclaration" && statement.declaration) {
      addFunction(bindings, statement.declaration);
      for (const name of declaredNames(statement.declaration)) bindings.exports.set(name, name);
    } else if (statement.type === "ExportNamedDeclaration" && isValue(statement, "exportKind")) {
      addExportList(bindings, statement, repoPath);
    } else if (statement.type === "ExportDefaultDeclaration") {
      const local = nameOf(statement.declaration) ?? addFunction(bindings, statement.declaration, "default");
      if (local) bindings.exports.set("default", local);
    } else addFunction(bindings, statement);
  }
  return bindings;
}

/** The modules a repo path implements, by its extensionless path. */
const modulesOf = (repoPath: string): LegacyModule[] =>
  ACTIVE_YEAR_MODULES.filter((module) => module.files.includes(repoPath.replace(/\.(ts|tsx)$/, "")));

/** The active-year names a dynamic `import("…")` (or `await import("…")`) exposes; empty otherwise. */
function dynamicImportNames(node: unknown, repoPath: string): Set<string> {
  const inner = isNode(node) && node.type === "AwaitExpression" ? node.argument : node;
  if (!isNode(inner) || inner.type !== "ImportExpression") return new Set();
  return new Set(activeYearModulesFor(inner.source, repoPath).flatMap((module) => module.names));
}

/**
 * Namespaces a function body binds from a dynamic import: `const m = await import("…")` adds `m`,
 * and `const { getActiveYear } = await import("…")` marks the body as reaching directly.
 */
function dynamicBindings(
  body: AstNode,
  repoPath: string,
): { namespaces: Map<string, Set<string>>; destructured: boolean } {
  const namespaces = new Map<string, Set<string>>();
  let destructured = false;
  walk(body, (node) => {
    if (node.type !== "VariableDeclarator") return;
    const names = dynamicImportNames(node.init, repoPath);
    if (names.size === 0 || !isNode(node.id)) return;
    const local = nameOf(node.id);
    if (local) namespaces.set(local, names);
    const keys =
      node.id.type === "ObjectPattern" ? ((node.id.properties as AstNode[]) ?? []).map((p) => nameOf(p.key)) : [];
    if (keys.some((key) => key && names.has(key))) destructured = true;
  });
  return { namespaces, destructured };
}

/** The namespace members a member expression reads: `ns.x` on a known namespace, or `(await import("…")).x`. */
function memberReaches(node: AstNode, namespaces: ReadonlyMap<string, Set<string>>, repoPath: string): boolean {
  const property = nameOf(node.property);
  if (!property || !isNode(node.object)) return false;
  const members =
    node.object.type === "Identifier"
      ? namespaces.get(node.object.name as string)
      : dynamicImportNames(
          node.object.type === "ParenthesizedExpression" ? node.object.expression : node.object,
          repoPath,
        );
  return members?.has(property) ?? false;
}

/**
 * Whether `body` uses a local name in `reaching`, a namespace member that is an active-year name,
 * or an active-year name it loads with a dynamic `import()`.
 */
function usesReader(body: AstNode, self: string, reaching: ReadonlySet<string>, bindings: FileBindings): boolean {
  const dynamic = dynamicBindings(body, bindings.repoPath);
  if (dynamic.destructured) return true;
  const namespaces = new Map([...bindings.namespaces, ...dynamic.namespaces]);
  let found = false;
  walk(body, (node) => {
    if (found) return;
    if (node.type === "Identifier" && node.name !== self && reaching.has(node.name as string)) found = true;
    if (node.type === "MemberExpression" && memberReaches(node, namespaces, bindings.repoPath)) found = true;
  });
  return found;
}

/**
 * Public export names of a file that reach an active-year name. A name in `excluded` (a public
 * name) is still reported but does not pass the reach on to its callers.
 */
function activeYearReachers(program: AstNode, repoPath: string, excluded: ReadonlySet<string>): string[] {
  const bindings = fileBindings(program, repoPath);
  const localOf = (name: string) => bindings.exports.get(name) ?? name;
  const ownNames = modulesOf(repoPath).flatMap((module) => module.names.map(localOf));
  const blocked = new Set([...excluded].map(localOf));
  const reached = new Set<string>();
  const propagating = new Set([...bindings.importedReaders, ...ownNames]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, body] of bindings.functions) {
      if (reached.has(name) || !usesReader(body, name, propagating, bindings)) continue;
      reached.add(name);
      if (!blocked.has(name)) propagating.add(name);
      changed = true;
    }
  }
  // An imported reader or namespace exported as is (`export { year as scopeFor }`) reaches too.
  const reaches = (local: string) =>
    reached.has(local) || bindings.importedReaders.has(local) || bindings.namespaces.has(local);
  const exported = [...bindings.exports].filter(([, local]) => reaches(local)).map(([name]) => name);
  return [...new Set([...exported, ...bindings.reExported])].sort();
}

/**
 * Exported functions in reader files that reach an active-year name but whose importers need not
 * count, each with why (playa-0i3qp.11.5.17). Anything else that reaches one goes in a module.
 */
const OPTIONAL_SCOPE = "no year or eventId returns the unscoped behavior; it never defaults to the configured year";
const ANNUAL_GUARD =
  "compares a scope it is given with the active year (an annual-only guard); it never picks the year";
const REGISTRAR = "an entry point (handler or job registration); the read stays in this listed file, not its registrar";

/** Next.js App Router entry points: the framework calls them and no file imports them. */
const ROUTE_HANDLERS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
const isFrameworkEntry = (file: string, name: string): boolean =>
  (/\/route\.tsx?$/.test(file) && ROUTE_HANDLERS.has(name)) ||
  (/\/(page|layout|template)\.tsx?$/.test(file) && name === "default");

const NON_DEFAULTING: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "apps/portal/src/lib/request-event-scope.ts": {
    getRequestEventScope:
      "the ADR-132 request scope every cut-over portal page takes; counting it would count each migrated page",
    getMemberRequestEventScope:
      "the member layout's form of getRequestEventScope; it adds year_not_current for a link year that is not the configured year and never picks another year",
    resolveRenderedEventScope: "403s a rendered annual scope that is no longer the configured year; never picks it",
  },
  "packages/mcp/src/tools/event-scope.ts": {
    resolveYearKeyedToolScope: "every MCP tool takes the MCP resolvers; only direct configured-year reads count",
    resolveYearedToolEventScope: "every MCP tool takes the MCP resolvers; only direct configured-year reads count",
  },
  "packages/mcp/src/tools/read.ts": { registerReadTools: REGISTRAR },
  "packages/mcp/src/tools/write.ts": { registerWriteTools: REGISTRAR },
  "packages/portal-data/src/email/admin-recipients.ts": { getEmailComposerOptions: ANNUAL_GUARD },
  "packages/portal-data/src/email/contact-sync-admin.ts": {
    setupEmailContacts: ANNUAL_GUARD,
    syncEmailContacts: ANNUAL_GUARD,
  },
  "packages/portal-data/src/payments/admin.ts": { applyAdminPaymentOperation: ANNUAL_GUARD },
  "packages/portal-data/src/payments/dues-scope.ts": {
    applyProfileLifecycle: ANNUAL_GUARD,
    profileLifecycleSkipReason: ANNUAL_GUARD,
  },
  "services/api/src/lib/event-scope.ts": {
    resolveOptionalCallerEventScope: OPTIONAL_SCOPE,
    resolveOptionalEventScope: OPTIONAL_SCOPE,
    resolveRequiredYearedEventScope: "no year or eventId is a 400; it never defaults to the configured year",
  },
  "services/api/src/jobs/givebutter-catalog.ts": { runGivebutterTierDriftCheck: REGISTRAR },
  "services/api/src/routes/v1/member-mobile-dashboard.ts": { registerMobileDashboard: REGISTRAR },
  "services/api/src/routes/v1/packing-organizer.ts": { registerPackingOrganizerRoutes: REGISTRAR },
  "services/api/src/routes/v1/shared/event-ticket-fields.ts": { resolveListScope: OPTIONAL_SCOPE },
};

/** Files whose exports may wrap an active-year read: every listed reader and every module file. */
function wrapperFiles(): string[] {
  const moduleFiles = ACTIVE_YEAR_MODULES.flatMap((module) =>
    [".ts", ".tsx"].map((ext) => `${module.files[0]}${ext}`).filter((file) => existsSync(join(ROOT, file))),
  );
  return [...new Set([...ACTIVE_YEAR_READER_PATHS, ...moduleFiles])].sort();
}

interface ClosureResult {
  /** `path: name` of an exported reacher in no module and not in NON_DEFAULTING. */
  readonly uncounted: string[];
  /** `path: name` of a NON_DEFAULTING entry that no longer reaches an active-year name. */
  readonly stale: string[];
}

function wrapperClosure(
  files: readonly string[],
  nonDefaulting: Readonly<Record<string, Readonly<Record<string, string>>>>,
): ClosureResult {
  const uncounted: string[] = [];
  const stale: string[] = [];
  for (const file of files) {
    const excluded = new Set(Object.keys(nonDefaulting[file] ?? {}));
    const counted = new Set(modulesOf(file).flatMap((module) => module.names));
    const reachers = new Set(activeYearReachers(parse(join(ROOT, file)), file, excluded));
    for (const name of reachers) {
      if (!counted.has(name) && !excluded.has(name) && !isFrameworkEntry(file, name))
        uncounted.push(`${file}: ${name}`);
    }
    for (const name of excluded) if (!reachers.has(name)) stale.push(`${file}: ${name}`);
  }
  for (const file of Object.keys(nonDefaulting)) if (!files.includes(file)) stale.push(`${file}: (not a reader file)`);
  return { uncounted, stale };
}

describe("active-year wrapper closure detection", () => {
  const route = "services/api/src/routes/v1/x.ts";
  const reachers = (lines: string[], excluded: string[] = [], at = route) =>
    activeYearReachers(parseSource(lines.join("\n")), at, new Set(excluded));
  const configuredYear = 'import { requireConfiguredCampYear } from "../../lib/event-scope";';

  it("finds exported functions that reach an active-year name, directly or through a local helper", () => {
    const wrapper = [
      configuredYear,
      "const pick = (orgId: string) => requireConfiguredCampYear(orgId);",
      "export async function scopeFor(orgId: string) { return pick(orgId); }",
      "export function optionalScope(orgId: string, year?: number) { return year ?? scopeFor(orgId); }",
      "export function callerOfOptional(orgId: string) { return optionalScope(orgId, 2026); }",
      "export function unrelated() { return 1; }",
    ];
    expect(reachers(wrapper)).toEqual(["callerOfOptional", "optionalScope", "scopeFor"]);
    // An excluded function is still reported, but its callers no longer reach through it.
    expect(reachers(wrapper, ["optionalScope"])).toEqual(["optionalScope", "scopeFor"]);
  });

  it("follows an exported const that aliases a reader or wraps one in a higher-order call", () => {
    expect(reachers([configuredYear, "export const scopeFor = requireConfiguredCampYear;"])).toEqual(["scopeFor"]);
    const cached = "export const scopeFor = cache(async (orgId: string) => requireConfiguredCampYear(orgId));";
    expect(reachers(['import { cache } from "react";', configuredYear, cached])).toEqual(["scopeFor"]);
    const viaLocal =
      "const pick = (orgId: string) => requireConfiguredCampYear(orgId);\nexport const scopeFor = cache(pick);";
    expect(reachers([configuredYear, viaLocal])).toEqual(["scopeFor"]);
    expect(reachers([configuredYear, "export const LIMIT = 10;"])).toEqual([]);
  });

  it("follows an export list, including an alias", () => {
    const listed = [
      configuredYear,
      "const scopeFor = (orgId: string) => requireConfiguredCampYear(orgId);",
      "const inner = (orgId: string) => scopeFor(orgId);",
      "export { scopeFor, inner as publicScope };",
    ];
    expect(reachers(listed)).toEqual(["publicScope", "scopeFor"]);
    expect(reachers(listed, ["publicScope"])).toEqual(["publicScope", "scopeFor"]);
  });

  it("follows default exports: a named or anonymous function, or an identifier", () => {
    const body = "(orgId: string) { return requireConfiguredCampYear(orgId); }";
    expect(reachers([configuredYear, `export default function scope${body}`])).toEqual(["default"]);
    expect(reachers([configuredYear, `export default function ${body}`])).toEqual(["default"]);
    const arrow = "export default (orgId: string) => requireConfiguredCampYear(orgId);";
    expect(reachers([configuredYear, arrow])).toEqual(["default"]);
    const byName = "const scope = (orgId: string) => requireConfiguredCampYear(orgId);\nexport default scope;";
    expect(reachers([configuredYear, byName])).toEqual(["default"]);
  });

  it("follows aliased and namespace imports, never a type-only one", () => {
    const aliased = 'import { requireConfiguredCampYear as year } from "../../lib/event-scope";';
    expect(reachers([aliased, "export const scope = (orgId: string) => year(orgId);"])).toEqual(["scope"]);
    const namespace = 'import * as eventScope from "../../lib/event-scope";';
    const viaMember = "export const scope = (orgId: string) => eventScope.requireConfiguredCampYear(orgId);";
    expect(reachers([namespace, viaMember])).toEqual(["scope"]);
    const otherMember = "export const scope = (orgId: string) => eventScope.resolveRequestEventScope(orgId, {});";
    expect(reachers([namespace, otherMember])).toEqual([]);
    const typeOnly = 'import type { requireConfiguredCampYear } from "../../lib/event-scope";';
    expect(reachers([typeOnly, "export const scope = () => requireConfiguredCampYear;"])).toEqual([]);
  });

  it("reports a re-export of an active-year name under its public name", () => {
    expect(reachers(['export { requireConfiguredCampYear as year } from "../../lib/event-scope";'])).toEqual(["year"]);
  });

  it("reports an imported reader or namespace exported from a local export list", () => {
    const aliased = 'import { requireConfiguredCampYear as year } from "../../lib/event-scope";';
    expect(reachers([aliased, "export { year as scopeFor };"])).toEqual(["scopeFor"]);
    expect(reachers([aliased, "export default year;"])).toEqual(["default"]);
    const namespace = 'import * as eventScope from "../../lib/event-scope";';
    expect(reachers([namespace, "export { eventScope };"])).toEqual(["eventScope"]);
  });

  it("follows star re-exports of an active-year module, never a type-only one", () => {
    const names = ACTIVE_YEAR_MODULES.filter((m) => m.files[0] === "services/api/src/lib/event-scope").flatMap(
      (m) => m.names,
    );
    expect(reachers(['export * from "../../lib/event-scope";'])).toEqual([...names].sort());
    expect(reachers(['export * as eventScope from "../../lib/event-scope";'])).toEqual(["eventScope"]);
    expect(reachers(['export type * from "../../lib/event-scope";'])).toEqual([]);
    expect(reachers(['export * from "../../lib/unrelated";'])).toEqual([]);
  });

  it("follows a dynamic import inside a function: destructured, bound, or read off the import", () => {
    const at = "packages/mcp/src/tools/x.ts";
    const spec = '"@playa-os/portal-data/settings/camp-year-lifecycle-reads"';
    const destructured = `export async function year(orgId: string) { const { getActiveYear } = await import(${spec}); return getActiveYear(orgId); }`;
    expect(reachers([destructured], [], at)).toEqual(["year"]);
    const aliased = `export async function year(orgId: string) { const { getActiveYear: read } = await import(${spec}); return read(orgId); }`;
    expect(reachers([aliased], [], at)).toEqual(["year"]);
    const bound = `export async function year(orgId: string) { const reads = await import(${spec}); return reads.getActiveYear(orgId); }`;
    expect(reachers([bound], [], at)).toEqual(["year"]);
    const direct = `export async function year(orgId: string) { return (await import(${spec})).getActiveYear(orgId); }`;
    expect(reachers([direct], [], at)).toEqual(["year"]);
    const helper = `async function inner(orgId: string) { const { getActiveYear } = await import(${spec}); return getActiveYear(orgId); }\nexport const outer = (orgId: string) => inner(orgId);`;
    expect(reachers([helper], [], at)).toEqual(["outer"]);
    const otherName = `export async function other() { const { listCampYears } = await import(${spec}); return listCampYears; }`;
    expect(reachers([otherName], [], at)).toEqual([]);
  });

  it("counts a module file's own names as reached, so its other exports are checked too", () => {
    const own = [
      "async function configuredCampYear() { return 1; }",
      "export const later = () => configuredCampYear();",
      "export { configuredCampYear };",
    ];
    const at = "apps/portal/src/lib/request-event-scope.ts";
    // configuredCampYear itself reads nothing here; as a module name it is counted either way.
    expect(reachers(own, [], at)).toEqual(["later"]);
  });
});

describe("Next.js entry points", () => {
  it("exempts route handlers and page, layout and template defaults, nothing else", () => {
    expect(isFrameworkEntry("apps/portal/src/app/api/x/route.ts", "GET")).toBe(true);
    expect(isFrameworkEntry("apps/portal/src/app/admin/x/page.tsx", "default")).toBe(true);
    expect(isFrameworkEntry("apps/portal/src/app/admin/layout.tsx", "default")).toBe(true);
    expect(isFrameworkEntry("apps/portal/src/app/admin/x/page.tsx", "loadPage")).toBe(false);
    expect(isFrameworkEntry("apps/portal/src/lib/route-helpers.ts", "GET")).toBe(false);
    expect(isFrameworkEntry("services/api/src/lib/event-scope.ts", "default")).toBe(false);
  });
});

describe("ADR-132 active-year wrapper closure", () => {
  it("every exported wrapper of an active-year read is in a module or in NON_DEFAULTING", () => {
    const { uncounted } = wrapperClosure(wrapperFiles(), NON_DEFAULTING);
    expect(
      uncounted,
      "add each to a module in ACTIVE_YEAR_MODULES so its importers count, or to NON_DEFAULTING with why they need not",
    ).toEqual([]);
  });

  it("NON_DEFAULTING has no stale entries", () => {
    const { stale } = wrapperClosure(wrapperFiles(), NON_DEFAULTING);
    expect(stale, "these no longer reach an active-year read; drop them").toEqual([]);
  });
});
