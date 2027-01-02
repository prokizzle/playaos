/**
 * Shared AST and module definitions for the ADR-132 legacy camp-year authority guards: the ratchet
 * (legacy-camp-year-authority.test.ts) and the active-year wrapper closure check
 * (active-year-wrapper-closure.test.ts). Not a test file.
 */

import { parseAst } from "vitest/node";

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate pnpm-workspace.yaml from ${process.cwd()}`);
}

export const ROOT = repoRoot();

export const PORTAL_DATA_QUERIES = "packages/portal-data/src/queries";
export const DB_QUERIES = "packages/db/src/queries";

export interface LegacyModule {
  /** Repo paths (without extension) that resolve to this module, barrels included. */
  readonly files: readonly string[];
  /** Package specifiers that resolve to this module, barrels included. */
  readonly specifiers: readonly string[];
  readonly names: readonly string[];
}

export const CAMP_YEARS_MODULE: LegacyModule = {
  files: [`${PORTAL_DATA_QUERIES}/camp-years`, PORTAL_DATA_QUERIES, `${PORTAL_DATA_QUERIES}/index`],
  specifiers: [
    "@playa-os/portal-data/queries/camp-years",
    "@playa-os/portal-data/queries",
    "@playa-os/portal-data/queries/index",
  ],
  names: ["upsertCampYear", "getCampYear", "getCampYearsForUsers", "isAttending"],
};

/** The camp-year lifecycle's own reads (playa-0i3qp.11.5.8): no barrel re-exports them. */
export const ACTIVE_YEAR_MODULE: LegacyModule = {
  files: ["packages/portal-data/src/settings/camp-year-lifecycle-reads"],
  specifiers: ["@playa-os/portal-data/settings/camp-year-lifecycle-reads"],
  names: ["getActiveYear", "getPlanningYear", "getPlanningYears", "hasNoCampYears"],
};

/** `@playa-os/db`'s own camp-years queries, reached through its root and `queries` barrels. */
export const DB_CAMP_YEARS_FILES = [
  `${DB_QUERIES}/camp-years`,
  DB_QUERIES,
  `${DB_QUERIES}/index`,
  "packages/db/src",
  "packages/db/src/index",
] as const;
export const DB_CAMP_YEARS_SPECIFIERS = ["@playa-os/db", "@playa-os/db/queries"] as const;

export const DB_CAMP_YEARS_MODULE: LegacyModule = {
  files: DB_CAMP_YEARS_FILES,
  specifiers: DB_CAMP_YEARS_SPECIFIERS,
  names: ["getCampYear", "isAttending"],
};

/** services/api wrappers whose no-scope default is the configured active camp year. */
export const API_EVENT_SCOPE_MODULE: LegacyModule = {
  files: ["services/api/src/lib/event-scope"],
  specifiers: [],
  names: [
    "configuredCampYear",
    "requireConfiguredCampYear",
    "resolveCallerYearedEventScope",
    "resolveEmbedYearedEventScope",
    "resolveMemberYearedEventScope",
    "resolvePaymentScope",
    "resolvePaymentWriteScope",
    "resolveYearedEventScope",
  ],
};

/**
 * The portal's configured-year read (playa-0i3qp.11.5.17). getRequestEventScope defaults through it
 * too, but it is the cutover target every migrated page takes, so only direct reads count.
 */
export const PORTAL_EVENT_SCOPE_MODULE: LegacyModule = {
  files: ["apps/portal/src/lib/request-event-scope"],
  specifiers: [],
  names: ["configuredCampYear"],
};

/** services/api helpers over the wrappers above whose no-scope default is the configured year. */
export const API_MEMBER_READ_SCOPE_MODULE: LegacyModule = {
  files: ["services/api/src/routes/v1/shared/member-read-scope"],
  specifiers: [],
  names: ["memberReadScope"],
};

/** The MCP's unscoped dues scope: always the configured camp year (playa-0i3qp.11.5.17). */
export const MCP_DUES_SCOPE_MODULE: LegacyModule = {
  files: ["packages/mcp/src/tools/annual-dues-status"],
  specifiers: [],
  names: ["resolveActiveDuesScope"],
};

export const API_APPLICANT_SCOPE_MODULE: LegacyModule = {
  files: ["services/api/src/routes/embed/applicant-scope"],
  specifiers: [],
  names: ["resolveApplicantReadScope"],
};

/**
 * The MCP's configured-year read (playa-0i3qp.11.5.8). Its own resolvers default the same way, but
 * every MCP tool takes them; this counts only the tools that read the configured year directly.
 */
export const MCP_EVENT_SCOPE_MODULE: LegacyModule = {
  files: ["packages/mcp/src/tools/event-scope"],
  specifiers: [],
  names: ["configuredCampYear"],
};

export const CAMP_YEARS_MODULES: readonly LegacyModule[] = [CAMP_YEARS_MODULE, DB_CAMP_YEARS_MODULE];
export const ACTIVE_YEAR_MODULES: readonly LegacyModule[] = [
  ACTIVE_YEAR_MODULE,
  API_EVENT_SCOPE_MODULE,
  API_MEMBER_READ_SCOPE_MODULE,
  API_APPLICANT_SCOPE_MODULE,
  MCP_DUES_SCOPE_MODULE,
  MCP_EVENT_SCOPE_MODULE,
  PORTAL_EVENT_SCOPE_MODULE,
];

/** Loose view of an oxc ESTree node (TypeScript-aware): only the fields this guard reads. */
export interface AstNode {
  readonly type: string;
  readonly [key: string]: unknown;
}

export const isNode = (value: unknown): value is AstNode =>
  typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

export function walk(node: AstNode, visit: (node: AstNode) => void): void {
  visit(node);
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) walk(child, visit);
    }
  }
}

export const nameOf = (node: unknown): string | undefined => {
  if (!isNode(node)) return undefined;
  if (node.type === "Identifier") return node.name as string;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  return undefined;
};

export function parseSource(text: string, lang: "ts" | "tsx" = "tsx"): AstNode {
  return parseAst(text, { lang } as Parameters<typeof parseAst>[1]) as unknown as AstNode;
}

export const toRepoPath = (path: string): string => relative(ROOT, path).split(sep).join("/");

/** The `@/*` alias root (`<app>/src`) for a file under apps/* or services/*. */
export function aliasRoot(fromRepoPath: string): string | undefined {
  const [group, app] = fromRepoPath.split("/");
  return (group === "apps" || group === "services") && app ? `${group}/${app}/src` : undefined;
}

export function isModuleSpecifier(specifier: unknown, fromRepoPath: string, module: LegacyModule): boolean {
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

export const parse = (path: string): AstNode =>
  parseSource(readFileSync(path, "utf8"), path.endsWith(".tsx") ? "tsx" : "ts");
