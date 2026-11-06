// @vitest-environment node

import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/**
 * Ratchet on the legacy annual camp-year authority (ADR-132, bead playa-0i3qp.11.5.1).
 *
 * Canonical event scope (`getRequestEventContext` in the portal, `resolveEventScope` in
 * `@playa-os/portal-data/org/event-scope`, which services/api wraps) replaces the org's "active camp year" and the per-member
 * `member_camp_years` rows as the operational authority. Until every consumer is
 * cut over, this guard freezes the legacy surface so it can only shrink:
 *
 *  1. CAMP_YEAR_HELPERS — files importing upsertCampYear / getCampYear /
 *     getCampYearsForUsers / isAttending from portal-data `queries/camp-years`, or the
 *     getCampYear / isAttending copies in `@playa-os/db`.
 *  2. ACTIVE_YEAR_READERS — files importing getActiveYear / getActiveCampYear /
 *     getPlanningYear / hasNoCampYears from portal-data `queries/active-year`,
 *     getOperationalCampYear from `@playa-os/db`, or a wrapper that reads the active year
 *     for its caller: the portal member dashboard's resolveActiveYear, and services/api's
 *     requireConfiguredCampYear / resolveYearedEventScope / resolveEmbedYearedEventScope (whose no-scope default is the
 *     configured active camp year). A new wrapper over a legacy helper is itself a reader:
 *     add it to ACTIVE_YEAR_MODULES so its importers are counted too.
 *  3. CAMP_YEAR_WRITERS — files calling Drizzle insert / update / delete on the
 *     `memberCampYears` or `campYears` tables.
 *
 * A file outside its allowlist fails with its path. An allowlist entry whose file no
 * longer matches is reported, and fails only under `STRICT=1` — parallel cutover PRs
 * can each drop a consumer without all editing this file; the close-out bead turns
 * STRICT on and prunes the lists.
 *
 * Parses each file to a TypeScript-aware AST (oxc, via `vitest/node`'s `parseAst`; the root
 * `typescript` is v7 and has no JS compiler API), so a comment, a string or a type-only import can neither
 * trip nor satisfy it. `apps/wafflecamp` is excluded: its own camp-years queries
 * write the frozen Waffles database and are governed by its legacy-db guard (ADR-103).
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
// biome-ignore lint/suspicious/noUndeclaredEnvVars: root Vitest is not a Turbo task; STRICT is an explicit opt-in.
const STRICT = process.env.STRICT === "1";

const PORTAL_DATA_QUERIES = "packages/portal-data/src/queries";
const DB_QUERIES = "packages/db/src/queries";

interface LegacyModule {
  /** Repo paths (without extension) that resolve to this module, barrels included. */
  readonly files: readonly string[];
  /** Package specifiers that resolve to this module, barrels included. */
  readonly specifiers: readonly string[];
  readonly names: readonly string[];
}

const CAMP_YEARS_MODULE: LegacyModule = {
  files: [`${PORTAL_DATA_QUERIES}/camp-years`, PORTAL_DATA_QUERIES, `${PORTAL_DATA_QUERIES}/index`],
  specifiers: [
    "@playa-os/portal-data/queries/camp-years",
    "@playa-os/portal-data/queries",
    "@playa-os/portal-data/queries/index",
  ],
  names: ["upsertCampYear", "getCampYear", "getCampYearsForUsers", "isAttending"],
};

const ACTIVE_YEAR_MODULE: LegacyModule = {
  files: [`${PORTAL_DATA_QUERIES}/active-year`, PORTAL_DATA_QUERIES, `${PORTAL_DATA_QUERIES}/index`],
  specifiers: [
    "@playa-os/portal-data/queries/active-year",
    "@playa-os/portal-data/queries",
    "@playa-os/portal-data/queries/index",
  ],
  names: ["getActiveYear", "getActiveCampYear", "getPlanningYear", "hasNoCampYears"],
};

/** `@playa-os/db`'s own camp-years queries, reached through its root and `queries` barrels. */
const DB_CAMP_YEARS_FILES = [
  `${DB_QUERIES}/camp-years`,
  DB_QUERIES,
  `${DB_QUERIES}/index`,
  "packages/db/src",
  "packages/db/src/index",
] as const;
const DB_CAMP_YEARS_SPECIFIERS = ["@playa-os/db", "@playa-os/db/queries"] as const;

const DB_CAMP_YEARS_MODULE: LegacyModule = {
  files: DB_CAMP_YEARS_FILES,
  specifiers: DB_CAMP_YEARS_SPECIFIERS,
  names: ["getCampYear", "isAttending"],
};

const DB_OPERATIONAL_YEAR_MODULE: LegacyModule = {
  files: DB_CAMP_YEARS_FILES,
  specifiers: DB_CAMP_YEARS_SPECIFIERS,
  names: ["getOperationalCampYear"],
};

/** Portal member dashboard wrapper: getActiveYear with a server-clock fallback. */
const DASHBOARD_ACTIVE_YEAR_MODULE: LegacyModule = {
  files: ["apps/portal/src/app/member/dashboard/queries/active-year"],
  specifiers: [],
  names: ["resolveActiveYear"],
};

/** services/api wrappers whose no-scope default is the configured active camp year. */
const API_EVENT_SCOPE_MODULE: LegacyModule = {
  files: ["services/api/src/lib/event-scope"],
  specifiers: [],
  names: ["requireConfiguredCampYear", "resolveEmbedYearedEventScope", "resolveYearedEventScope"],
};

const CAMP_YEARS_MODULES: readonly LegacyModule[] = [CAMP_YEARS_MODULE, DB_CAMP_YEARS_MODULE];
const ACTIVE_YEAR_MODULES: readonly LegacyModule[] = [
  ACTIVE_YEAR_MODULE,
  DB_OPERATIONAL_YEAR_MODULE,
  DASHBOARD_ACTIVE_YEAR_MODULE,
  API_EVENT_SCOPE_MODULE,
];

const LEGACY_TABLES = new Set(["memberCampYears", "campYears"]);
const WRITE_METHODS = new Set(["insert", "update", "delete"]);

/** Loose view of an oxc ESTree node (TypeScript-aware): only the fields this guard reads. */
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

const toRepoPath = (path: string): string => relative(ROOT, path).split(sep).join("/");

/** The `@/*` alias root (`<app>/src`) for a file under apps/* or services/*. */
function aliasRoot(fromRepoPath: string): string | undefined {
  const [group, app] = fromRepoPath.split("/");
  return (group === "apps" || group === "services") && app ? `${group}/${app}/src` : undefined;
}

function isModuleSpecifier(specifier: unknown, fromRepoPath: string, module: LegacyModule): boolean {
  if (typeof specifier !== "string") return false;
  if (module.specifiers.includes(specifier)) return true;
  let base: string | undefined;
  let rest = specifier;
  if (specifier.startsWith(".")) base = dirname(fromRepoPath);
  else if (specifier.startsWith("@/")) [base, rest] = [aliasRoot(fromRepoPath), specifier.slice(2)];
  if (base === undefined) return false;
  const target = toRepoPath(resolve(ROOT, base, rest)).replace(/\.(ts|tsx|js)$/, "");
  return module.files.includes(target);
}

/** Legacy names this file imports from any of `modules`, deduplicated and sorted. */
function legacyImports(program: AstNode, repoPath: string, modules: readonly LegacyModule[]): string[] {
  return [...new Set(modules.flatMap((module) => legacyHelperImports(program, repoPath, module)))].sort();
}

/** Legacy helper names this file imports or re-exports as values from `module` (`*` = whole module). */
function legacyHelperImports(program: AstNode, repoPath: string, module: LegacyModule): string[] {
  const found = new Set<string>();
  const fromModule = (source: unknown): boolean => isNode(source) && isModuleSpecifier(source.value, repoPath, module);
  const isValue = (node: AstNode, kindKey: "importKind" | "exportKind"): boolean => node[kindKey] !== "type";

  walk(program, (node) => {
    if (node.type === "ImportExpression" && fromModule(node.source)) found.add("*");
    if (node.type === "ExportAllDeclaration" && isValue(node, "exportKind") && fromModule(node.source)) found.add("*");
    const isImport = node.type === "ImportDeclaration" && isValue(node, "importKind");
    const isReExport = node.type === "ExportNamedDeclaration" && isValue(node, "exportKind");
    if (!(isImport || isReExport) || !fromModule(node.source)) return;
    for (const specifier of (node.specifiers as AstNode[]) ?? []) {
      if (specifier.type === "ImportNamespaceSpecifier") found.add("*");
      if (specifier.type !== "ImportSpecifier" && specifier.type !== "ExportSpecifier") continue;
      const kind = specifier.type === "ImportSpecifier" ? "importKind" : "exportKind";
      const name = nameOf(specifier.type === "ImportSpecifier" ? specifier.imported : specifier.local);
      if (name && isValue(specifier, kind) && module.names.includes(name)) found.add(name);
    }
  });
  return [...found].sort();
}

/** Local identifiers bound to a legacy table, including `import { campYears as cy }`. */
function legacyTableBindings(program: AstNode): Map<string, string> {
  const bindings = new Map([...LEGACY_TABLES].map((name) => [name, name]));
  for (const statement of (program.body as AstNode[]) ?? []) {
    if (statement.type !== "ImportDeclaration") continue;
    for (const specifier of (statement.specifiers as AstNode[]) ?? []) {
      const imported = specifier.type === "ImportSpecifier" ? nameOf(specifier.imported) : undefined;
      const local = nameOf(specifier.local);
      if (imported && local && LEGACY_TABLES.has(imported)) bindings.set(local, imported);
    }
  }
  return bindings;
}

/** Writes like `db.insert(memberCampYears)` or `tx.delete(schema.campYears)`, as `insert(memberCampYears)`. */
function legacyTableWrites(program: AstNode): string[] {
  const bindings = legacyTableBindings(program);
  const found = new Set<string>();
  const tableName = (node: unknown): string | undefined => {
    if (!isNode(node)) return undefined;
    if (node.type === "Identifier") return bindings.get(node.name as string);
    if (node.type !== "MemberExpression" || node.computed) return undefined;
    const property = nameOf(node.property);
    return property && LEGACY_TABLES.has(property) ? property : undefined;
  };
  walk(program, (node) => {
    if (node.type !== "CallExpression" || !isNode(node.callee) || node.callee.type !== "MemberExpression") return;
    const method = node.callee.computed ? undefined : nameOf(node.callee.property);
    if (!method || !WRITE_METHODS.has(method)) return;
    const table = tableName((node.arguments as unknown[])[0]);
    if (table) found.add(`${method}(${table})`);
  });
  return [...found].sort();
}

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

const parse = (path: string): AstNode => parseSource(readFileSync(path, "utf8"), path.endsWith(".tsx") ? "tsx" : "ts");

interface ScannedFile {
  readonly path: string;
  readonly matches: readonly string[];
}

interface RatchetResult {
  /** Matching files that are not allowlisted, with what matched. */
  readonly unlisted: string[];
  /** Allowlisted files that no longer match (deleted, or cut over). */
  readonly stale: string[];
}

/** Pure ratchet comparison: what is new outside the allowlist, and which entries went stale. */
function compareRatchet(scanned: readonly ScannedFile[], allowlist: readonly string[]): RatchetResult {
  const listed = new Set(allowlist);
  const matched = new Set(scanned.map((file) => file.path));
  return {
    unlisted: scanned
      .filter((file) => !listed.has(file.path))
      .map((file) => `${file.path} (${file.matches.join(", ")})`),
    stale: allowlist.filter((path) => !matched.has(path)),
  };
}

/** Stale entries fail only under STRICT=1; otherwise they are reported so parallel cutovers need not edit this file. */
function staleVerdict(stale: readonly string[], strict: boolean): "ok" | "report" | "fail" {
  if (stale.length === 0) return "ok";
  return strict ? "fail" : "report";
}

/**
 * Files importing the legacy per-member camp-year helpers (upsertCampYear, getCampYear,
 * getCampYearsForUsers, isAttending). Cut each over to event participation, then drop it.
 */
const CAMP_YEAR_HELPERS: readonly string[] = [
  "apps/portal/src/app/admin/members/[id]/admin-member-bike-panel.tsx",
  "apps/portal/src/app/admin/members/actions.ts",
  "apps/portal/src/app/admin/shifts/shift-assignment-actions.ts",
  "apps/portal/src/app/admin/shifts/shift-query-actions.ts",
  "apps/portal/src/app/admin/tickets/actions.ts",
  "apps/portal/src/app/admin/vehicle-passes/actions.ts",
  "apps/portal/src/app/api/admin/applications/[id]/route.ts",
  "apps/portal/src/app/api/admin/members/[id]/route.ts",
  "apps/portal/src/app/api/member/profile/route.ts",
  "apps/portal/src/app/member/directory/[id]/page.tsx",
  "apps/portal/src/app/member/profile/actions.ts",
  "packages/db/src/index.ts",
  "packages/db/src/queries/index.ts",
  "packages/portal-data/src/members/admin-import.ts",
  "packages/portal-data/src/members/admin-operations.ts",
  "packages/portal-data/src/members/main-event-sync.ts",
  "packages/portal-data/src/members/onboarding-update.ts",
  "packages/portal-data/src/members/self-profile.ts",
  "packages/portal-data/src/participation/write.ts",
  "packages/portal-data/src/queries/index.ts",
  "packages/portal-data/src/queries/member-groups-edit.ts",
  "packages/portal-data/src/shelters/payer-requests.ts",
  "packages/portal-data/src/shelters/social.ts",
  "services/api/src/routes/v1/tickets.ts",
  "services/api/src/routes/v1/vehicle-passes.ts",
];

/**
 * Files reading the org's "active" / "planning" camp year. Cut each over to
 * getRequestEventContext (portal) or resolveEventScope (portal-data org/event-scope), then drop it.
 */
const ACTIVE_YEAR_READERS: readonly string[] = [
  "apps/portal/src/app/admin/bikes/page.tsx",
  "apps/portal/src/app/admin/bookkeeping/actions.ts",
  "apps/portal/src/app/admin/bookkeeping/page.tsx",
  "apps/portal/src/app/admin/bookkeeping/setup/page.tsx",
  "apps/portal/src/app/admin/budget/page.tsx",
  "apps/portal/src/app/admin/calendar/actions.ts",
  "apps/portal/src/app/admin/contacts-sync/actions.ts",
  "apps/portal/src/app/admin/contacts/actions.ts",
  "apps/portal/src/app/admin/dashboard/sections/dashboard-header.tsx",
  "apps/portal/src/app/admin/dashboard/sections/dashboard-stats.tsx",
  "apps/portal/src/app/admin/dashboard/sections/needs-attention.tsx",
  "apps/portal/src/app/admin/dues/page.tsx",
  "apps/portal/src/app/admin/email/history/page.tsx",
  "apps/portal/src/app/admin/export/actions.ts",
  "apps/portal/src/app/admin/export/page.tsx",
  "apps/portal/src/app/admin/headcounts/arrivals/page.tsx",
  "apps/portal/src/app/admin/headcounts/page.tsx",
  "apps/portal/src/app/admin/important-dates/page.tsx",
  "apps/portal/src/app/admin/kitchen/briefing/page.tsx",
  "apps/portal/src/app/admin/logistics/page.tsx",
  "apps/portal/src/app/admin/logistics/unsure-dates/actions.ts",
  "apps/portal/src/app/admin/meetings/page.tsx",
  "apps/portal/src/app/admin/members/[id]/admin-member-bike-panel.tsx",
  "apps/portal/src/app/admin/members/[id]/admin-member-shelter-panel.tsx",
  "apps/portal/src/app/admin/members/[id]/member-add-ons-panel.tsx",
  "apps/portal/src/app/admin/members/actions.ts",
  "apps/portal/src/app/admin/packing-list/page.tsx",
  "apps/portal/src/app/admin/payments/actions.ts",
  "apps/portal/src/app/admin/payments/page.tsx",
  "apps/portal/src/app/admin/reports/meals/page.tsx",
  "apps/portal/src/app/admin/roster/build-week/page.tsx",
  "apps/portal/src/app/admin/roster/strike-crew/page.tsx",
  "apps/portal/src/app/admin/sap/actions.ts",
  "apps/portal/src/app/admin/sap/page.tsx",
  "apps/portal/src/app/admin/scholarships/actions.ts",
  "apps/portal/src/app/admin/scholarships/page.tsx",
  "apps/portal/src/app/admin/settings/add-ons/actions.ts",
  "apps/portal/src/app/admin/settings/commitments/actions.ts",
  "apps/portal/src/app/admin/settings/fees/actions.ts",
  "apps/portal/src/app/admin/settings/givebutter-widgets/page.tsx",
  "apps/portal/src/app/admin/shelters/map/page.tsx",
  "apps/portal/src/app/admin/shelters/page.tsx",
  "apps/portal/src/app/admin/shifts/page.tsx",
  "apps/portal/src/app/admin/shifts/shift-batch-actions.ts",
  "apps/portal/src/app/admin/shifts/shift-query-actions.ts",
  "apps/portal/src/app/admin/tasks/actions.ts",
  "apps/portal/src/app/admin/tasks/page.tsx",
  "apps/portal/src/app/admin/tickets/actions.ts",
  "apps/portal/src/app/admin/tickets/page.tsx",
  "apps/portal/src/app/admin/vehicle-passes/actions.ts",
  "apps/portal/src/app/admin/vehicle-passes/page.tsx",
  "apps/portal/src/app/admin/vendors/page.tsx",
  "apps/portal/src/app/api/admin/members/[id]/route.ts",
  "apps/portal/src/app/api/member/bikes/route.ts",
  "apps/portal/src/app/api/member/dashboard/route.ts",
  "apps/portal/src/app/api/member/directory/route.ts",
  "apps/portal/src/app/api/member/documents/route.ts",
  "apps/portal/src/app/api/member/gates/route.ts",
  "apps/portal/src/app/api/member/packing/route.ts",
  "apps/portal/src/app/api/member/profile/route.ts",
  "apps/portal/src/app/api/member/shifts/route.ts",
  "apps/portal/src/app/member/bikes/actions.ts",
  "apps/portal/src/app/member/bikes/page.tsx",
  "apps/portal/src/app/member/dashboard/queries/active-year.ts",
  "apps/portal/src/app/member/dashboard/sections/meetings-section.tsx",
  "apps/portal/src/app/member/dashboard/sections/needs-attention-section.tsx",
  "apps/portal/src/app/member/dashboard/sections/profile-section.tsx",
  "apps/portal/src/app/member/dashboard/sections/readiness-section.tsx",
  "apps/portal/src/app/member/dashboard/sections/status-cards-section.tsx",
  "apps/portal/src/app/member/directory/[id]/page.tsx",
  "apps/portal/src/app/member/directory/page.tsx",
  "apps/portal/src/app/member/documents/load-member-documents.ts",
  "apps/portal/src/app/member/group/page.tsx",
  "apps/portal/src/app/member/meetings/page.tsx",
  "apps/portal/src/app/member/packing/actions.ts",
  "apps/portal/src/app/member/packing/page.tsx",
  "apps/portal/src/app/member/pay-dues/page.tsx",
  "apps/portal/src/app/member/profile/actions.ts",
  "apps/portal/src/app/member/profile/page.tsx",
  "apps/portal/src/lib/request-event-scope.ts",
  "packages/db/src/index.ts",
  "packages/db/src/queries/index.ts",
  "packages/mcp/src/tools/annual-dues-status.ts",
  "packages/mcp/src/tools/camp-read.ts",
  "packages/mcp/src/tools/event-scope.ts",
  "packages/mcp/src/tools/read.ts",
  "packages/portal-data/src/applications/application-scope.ts",
  "packages/portal-data/src/applications/workflow-options.ts",
  "packages/portal-data/src/email/admin-marketing.ts",
  "packages/portal-data/src/email/admin-recipients.ts",
  "packages/portal-data/src/email/resend-contacts.ts",
  "packages/portal-data/src/gates/bulk.ts",
  "packages/portal-data/src/gates/server.ts",
  "packages/portal-data/src/meetings/write.ts",
  "packages/portal-data/src/members/accounts-promote-to-active.ts",
  "packages/portal-data/src/members/bootstrap.ts",
  "packages/portal-data/src/members/directory-options.ts",
  "packages/portal-data/src/members/mobile-dashboard.ts",
  "packages/portal-data/src/payments/admin-pages.ts",
  "packages/portal-data/src/payments/admin.ts",
  "packages/portal-data/src/payments/dues-scope.ts",
  "packages/portal-data/src/payments/member-page.ts",
  "packages/portal-data/src/queries/index.ts",
  "packages/portal-data/src/queries/member-groups-dashboard.ts",
  "packages/portal-data/src/queries/member-groups-edit.ts",
  "packages/portal-data/src/queries/sap.ts",
  "packages/portal-data/src/scheduling/calendar-feed.ts",
  "packages/portal-data/src/scholarships/admin-read.ts",
  "packages/portal-data/src/scholarships/provider-write.ts",
  "packages/portal-data/src/scholarships/write.ts",
  "packages/portal-data/src/settings/admin.ts",
  "packages/portal-data/src/settings/givebutter-catalog-admin.ts",
  "packages/portal-data/src/settings/givebutter-widgets-admin.ts",
  "packages/portal-data/src/settings/important-dates-admin.ts",
  "packages/portal-data/src/sheetdb/service.ts",
  "packages/portal-data/src/shelters/member-page.ts",
  "packages/portal-data/src/shelters/owner.ts",
  "packages/portal-data/src/shifts/admin-workflow.ts",
  "packages/portal-data/src/shifts/member-mobile.ts",
  "packages/portal-data/src/shifts/member-view.ts",
  "packages/portal-data/src/shifts/planner.ts",
  "packages/portal-data/src/shifts/signup-guards.ts",
  "packages/portal-data/src/waivers/vars.ts",
  "services/api/src/lib/event-scope.ts",
  "services/api/src/routes/embed/applications.ts",
  "services/api/src/routes/embed/dues.ts",
  "services/api/src/routes/v1/applications-admin.ts",
  "services/api/src/routes/v1/bike-interest-admin.ts",
  "services/api/src/routes/v1/bike-rentals.ts",
  "services/api/src/routes/v1/bikes.ts",
  "services/api/src/routes/v1/bookkeeping.ts",
  "services/api/src/routes/v1/documents-management.ts",
  "services/api/src/routes/v1/documents.ts",
  "services/api/src/routes/v1/dues.ts",
  "services/api/src/routes/v1/emails-admin.ts",
  "services/api/src/routes/v1/important-dates-admin.ts",
  "services/api/src/routes/v1/logistics.ts",
  "services/api/src/routes/v1/meetings.ts",
  "services/api/src/routes/v1/member-payments.ts",
  "services/api/src/routes/v1/members-admin-operations.ts",
  "services/api/src/routes/v1/members.ts",
  "services/api/src/routes/v1/onboarding.ts",
  "services/api/src/routes/v1/org.ts",
  "services/api/src/routes/v1/packing-organizer.ts",
  "services/api/src/routes/v1/packing.ts",
  "services/api/src/routes/v1/payments-admin.ts",
  "services/api/src/routes/v1/sap.ts",
  "services/api/src/routes/v1/scheduling-feed.ts",
  "services/api/src/routes/v1/scholarships-admin.ts",
  "services/api/src/routes/v1/scholarships.ts",
  "services/api/src/routes/v1/shared/event-ticket-fields.ts",
  "services/api/src/routes/v1/sheetdb.ts",
  "services/api/src/routes/v1/shelter-payer-requests.ts",
  "services/api/src/routes/v1/shelter-self.ts",
  "services/api/src/routes/v1/shelters-admin-operations.ts",
  "services/api/src/routes/v1/shelters.ts",
  "services/api/src/routes/v1/shift-member-mobile.ts",
  "services/api/src/routes/v1/shift-member-view.ts",
  "services/api/src/routes/v1/shift-operations.ts",
  "services/api/src/routes/v1/shift-planner.ts",
  "services/api/src/routes/v1/shift-workflow.ts",
  "services/api/src/routes/v1/shifts.ts",
  "services/api/src/routes/v1/tickets.ts",
  "services/api/src/routes/v1/vehicle-passes.ts",
];

/** Files writing `member_camp_years` or `camp_years` through Drizzle. */
const CAMP_YEAR_WRITERS: readonly string[] = [
  "apps/portal/src/app/admin/bookkeeping/actions.ts",
  "apps/portal/src/app/admin/settings/years/actions.ts",
  "packages/db/src/queries/tickets.ts",
  "packages/portal-data/src/applications/transition.ts",
  "packages/portal-data/src/members/accounts-promote-to-active.ts",
  "packages/portal-data/src/members/provision.ts",
  "packages/portal-data/src/members/self-profile.ts",
  "packages/portal-data/src/members/update-full.ts",
  "packages/portal-data/src/queries/camp-years.ts",
  "packages/portal-data/src/settings/bookkeeping-admin.ts",
  "packages/portal-data/src/shelters/owner.ts",
];

interface WorkspaceFile {
  readonly path: string;
  readonly campYearHelpers: string[];
  readonly activeYearReaders: string[];
  readonly writes: string[];
}

let workspaceScan: readonly WorkspaceFile[] | undefined;

/** Walks and parses the workspace on first use, so collection and filtered runs skip the scan. */
function scanWorkspace(): readonly WorkspaceFile[] {
  workspaceScan ??= SCAN_ROOTS.flatMap((dir) => listSourceFiles(join(ROOT, dir)))
    .sort()
    .map((path) => {
      const source = parse(path);
      const repoPath = toRepoPath(path);
      return {
        path: repoPath,
        campYearHelpers: legacyImports(source, repoPath, CAMP_YEARS_MODULES),
        activeYearReaders: legacyImports(source, repoPath, ACTIVE_YEAR_MODULES),
        writes: legacyTableWrites(source),
      };
    });
  return workspaceScan;
}

const surface = (pick: (file: WorkspaceFile) => string[]): ScannedFile[] =>
  scanWorkspace()
    .map((file) => ({ path: file.path, matches: pick(file) }))
    .filter((file) => file.matches.length > 0);

const RATCHETS = [
  {
    name: "CAMP_YEAR_HELPERS",
    allowlist: CAMP_YEAR_HELPERS,
    found: () => surface((file) => file.campYearHelpers),
    fix: "read event participation via getRequestEventContext / resolveEventScope instead of the camp-years helpers",
  },
  {
    name: "ACTIVE_YEAR_READERS",
    allowlist: ACTIVE_YEAR_READERS,
    found: () => surface((file) => file.activeYearReaders),
    fix: "resolve the request's event via getRequestEventContext / resolveEventScope instead of the active camp year",
  },
  {
    name: "CAMP_YEAR_WRITERS",
    allowlist: CAMP_YEAR_WRITERS,
    found: () => surface((file) => file.writes),
    fix: "write canonical event participation instead of member_camp_years / camp_years",
  },
] as const;

describe("legacy camp-year authority detection", () => {
  const source = (text: string) => parseSource(text);
  const at = "apps/portal/src/app/x.ts";

  it("flags value imports of the active-year helpers, including aliases and barrels", () => {
    const aliased = 'import { getActiveCampYear as year } from "@playa-os/portal-data/queries/active-year";';
    expect(legacyHelperImports(source(aliased), at, ACTIVE_YEAR_MODULE)).toEqual(["getActiveCampYear"]);
    const barrel = 'import { getActiveYear, listX } from "@playa-os/portal-data/queries";';
    expect(legacyHelperImports(source(barrel), at, ACTIVE_YEAR_MODULE)).toEqual(["getActiveYear"]);
    const indexBarrel = 'import { getActiveYear } from "@playa-os/portal-data/queries/index";';
    expect(legacyHelperImports(source(indexBarrel), at, ACTIVE_YEAR_MODULE)).toEqual(["getActiveYear"]);
    const campYearsIndex = 'import { upsertCampYear } from "@playa-os/portal-data/queries/index";';
    expect(legacyHelperImports(source(campYearsIndex), at, CAMP_YEARS_MODULE)).toEqual(["upsertCampYear"]);
  });

  it("resolves relative specifiers inside portal-data", () => {
    const inMembers = "packages/portal-data/src/members/x.ts";
    const relativeImport = 'import { upsertCampYear } from "../queries/camp-years";';
    expect(legacyHelperImports(source(relativeImport), inMembers, CAMP_YEARS_MODULE)).toEqual(["upsertCampYear"]);
    const sibling = 'import { isAttending } from "./camp-years";';
    const inQueries = `${PORTAL_DATA_QUERIES}/x.ts`;
    expect(legacyHelperImports(source(sibling), inQueries, CAMP_YEARS_MODULE)).toEqual(["isAttending"]);
    expect(legacyHelperImports(source(sibling), inMembers, CAMP_YEARS_MODULE)).toEqual([]);
  });

  it("flags re-exports, namespace imports and dynamic imports", () => {
    expect(
      legacyHelperImports(
        source('export * from "./active-year";'),
        `${PORTAL_DATA_QUERIES}/index.ts`,
        ACTIVE_YEAR_MODULE,
      ),
    ).toEqual(["*"]);
    const ns = 'import * as years from "@playa-os/portal-data/queries/active-year";';
    expect(legacyHelperImports(source(ns), at, ACTIVE_YEAR_MODULE)).toEqual(["*"]);
    const dynamic = 'const m = await import("@playa-os/portal-data/queries/camp-years");';
    expect(legacyHelperImports(source(dynamic), at, CAMP_YEARS_MODULE)).toEqual(["*"]);
  });

  it("ignores type-only imports, unrelated names and other camp-years modules", () => {
    const typeOnly = 'import type { CampYearDates } from "@playa-os/portal-data/queries/camp-years";';
    expect(legacyHelperImports(source(typeOnly), at, CAMP_YEARS_MODULE)).toEqual([]);
    const inlineType = 'import { type getCampYear } from "@playa-os/portal-data/queries/camp-years";';
    expect(legacyHelperImports(source(inlineType), at, CAMP_YEARS_MODULE)).toEqual([]);
    const other = 'import { getYearsAttended } from "@playa-os/portal-data/queries/camp-years";';
    expect(legacyHelperImports(source(other), at, CAMP_YEARS_MODULE)).toEqual([]);
    const wafflecamp = 'import { upsertCampYear } from "@/lib/queries/camp-years";';
    expect(legacyHelperImports(source(wafflecamp), at, CAMP_YEARS_MODULE)).toEqual([]);
  });

  it("flags the @playa-os/db camp-year readers through its root and queries barrels", () => {
    const root = 'import { getOperationalCampYear, listCampYearsWithCounts } from "@playa-os/db";';
    expect(legacyImports(source(root), at, ACTIVE_YEAR_MODULES)).toEqual(["getOperationalCampYear"]);
    const queries = 'import { isAttending } from "@playa-os/db/queries";';
    expect(legacyImports(source(queries), at, CAMP_YEARS_MODULES)).toEqual(["isAttending"]);
    const barrel = 'export * from "./queries";';
    expect(legacyImports(source(barrel), "packages/db/src/index.ts", ACTIVE_YEAR_MODULES)).toEqual(["*"]);
    const unrelated = 'import { getYearFinanceSummary } from "@playa-os/db";';
    expect(legacyImports(source(unrelated), at, ACTIVE_YEAR_MODULES)).toEqual([]);
  });

  it("flags importers of active-year wrappers, by relative path or the @/ alias", () => {
    const section = "apps/portal/src/app/member/dashboard/sections/x.tsx";
    const relativeImport = 'import { resolveActiveYear } from "../queries/active-year";';
    expect(legacyImports(source(relativeImport), section, ACTIVE_YEAR_MODULES)).toEqual(["resolveActiveYear"]);
    const alias = 'import { resolveActiveYear } from "@/app/member/dashboard/queries/active-year";';
    expect(legacyImports(source(alias), at, ACTIVE_YEAR_MODULES)).toEqual(["resolveActiveYear"]);
    const route = "services/api/src/routes/v1/x.ts";
    const scope = 'import { resolveRequestEventScope, resolveYearedEventScope } from "../../lib/event-scope";';
    expect(legacyImports(source(scope), route, ACTIVE_YEAR_MODULES)).toEqual(["resolveYearedEventScope"]);
    const elsewhere = 'import { requireConfiguredCampYear } from "../../lib/event-scope";';
    expect(legacyImports(source(elsewhere), "apps/portal/src/app/a/b.ts", ACTIVE_YEAR_MODULES)).toEqual([]);
  });

  it("flags Drizzle writes to the legacy tables, including aliased and namespaced tables", () => {
    expect(legacyTableWrites(source("await tx.insert(memberCampYears).values(v);"))).toEqual([
      "insert(memberCampYears)",
    ]);
    const aliased = 'import { campYears as cy } from "@playa-os/db/schema";\nawait dbAdmin.update(cy).set(v);';
    expect(legacyTableWrites(source(aliased))).toEqual(["update(campYears)"]);
    expect(legacyTableWrites(source("await db.delete(schema.memberCampYears);"))).toEqual(["delete(memberCampYears)"]);
  });

  it("ignores reads, comments, strings and other tables", () => {
    expect(legacyTableWrites(source("await db.select().from(memberCampYears);"))).toEqual([]);
    expect(legacyTableWrites(source('// tx.insert(memberCampYears)\nconst s = "db.update(campYears)";'))).toEqual([]);
    expect(legacyTableWrites(source("await tx.insert(eventParticipations).values(v);"))).toEqual([]);
  });

  it("fails a new file outside the allowlist with its path, and reports stale entries", () => {
    const scratch = { path: "apps/portal/src/app/scratch.ts", matches: ["getActiveCampYear"] };
    const writer = { path: "packages/portal-data/src/scratch.ts", matches: ["insert(memberCampYears)"] };
    const result = compareRatchet([scratch, writer], ["apps/portal/src/app/kept.ts"]);
    expect(result.unlisted).toEqual([
      "apps/portal/src/app/scratch.ts (getActiveCampYear)",
      "packages/portal-data/src/scratch.ts (insert(memberCampYears))",
    ]);
    expect(result.stale).toEqual(["apps/portal/src/app/kept.ts"]);
    expect(compareRatchet([scratch], [scratch.path])).toEqual({ unlisted: [], stale: [] });
  });

  it("fails stale entries only under STRICT=1", () => {
    expect(staleVerdict([], true)).toBe("ok");
    expect(staleVerdict(["apps/portal/src/app/gone.ts"], false)).toBe("report");
    expect(staleVerdict(["apps/portal/src/app/gone.ts"], true)).toBe("fail");
  });
});

describe("ADR-132 legacy camp-year authority ratchet", () => {
  // The full-workspace walk is slow on CI runners (over 10s there, 3-4s locally).
  it("scans every scan root and skips apps/wafflecamp", () => {
    const paths = scanWorkspace().map((file) => file.path);
    const emptyRoots = SCAN_ROOTS.filter((root) => !paths.some((path) => path.startsWith(`${root}/`)));
    expect(emptyRoots).toEqual([]);
    expect(paths.some((path) => path.startsWith("apps/wafflecamp/"))).toBe(false);
  }, 60_000);

  it("every legacy module still exists, so a rename cannot silently empty a ratchet", () => {
    const exists = (file: string): boolean => [".ts", ".tsx"].some((ext) => existsSync(join(ROOT, `${file}${ext}`)));
    const missing = [...CAMP_YEARS_MODULES, ...ACTIVE_YEAR_MODULES]
      .map((module) => module.files[0])
      .filter((file) => file !== undefined && !exists(file));
    expect(missing).toEqual([]);
  });

  it.each(RATCHETS)("$name: no file outside the allowlist", ({ name, allowlist, found, fix }) => {
    const { unlisted } = compareRatchet(found(), allowlist);
    expect(unlisted, `${fix}; ${name} may only shrink`).toEqual([]);
  });

  it.each(RATCHETS)("$name: allowlist is sorted and unique", ({ allowlist }) => {
    expect([...new Set(allowlist)].sort()).toEqual(allowlist);
  });

  it.for(RATCHETS)("$name: stale entries are reported (fail under STRICT=1)", async (ratchet, { annotate }) => {
    const { stale } = compareRatchet(ratchet.found(), ratchet.allowlist);
    const verdict = staleVerdict(stale, STRICT);
    if (verdict === "report") {
      await annotate(`${ratchet.name} has stale entries; drop them: ${stale.join(", ")}`, "warning");
    }
    expect(verdict === "fail" ? stale : [], `${ratchet.name} entries no longer match; drop them`).toEqual([]);
  });
});
