// @vitest-environment node

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * ADR-103 governing rule (PLA-1388): under `PLAYAOS_BACKEND=playaos` no page,
 * route handler, server action or MCP tool may read or write the legacy Waffles
 * database. Every request path that can reach a legacy Supabase client must
 * therefore make a backend decision itself — swap to the PlayaOS facade, link
 * out to the portal, or hide — or be listed below with the reason it is safe.
 *
 * "Reaches a legacy client" means a value import of one of the factories in
 * {@link LEGACY_FACTORIES}. "Makes a backend decision" means the file calls one
 * of {@link BACKEND_GATES}. Uses the TypeScript AST, so a comment or a type-only
 * import can neither trip nor satisfy it.
 *
 * Scanned: everything under `src/app` and `src/lib/mcp`, plus any `"use server"`
 * module elsewhere in `src` (each export of one is a callable Server Action).
 */

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const SCAN_DIRS = [join(SRC, "app"), join(SRC, "lib", "mcp")];

/** Module specifier → value exports that hand back a legacy Supabase client. */
const LEGACY_FACTORIES: Record<string, readonly string[]> = {
  "@/lib/supabase": ["createClient", "createServerClient"],
  "@/lib/supabase/server": ["createClient", "createServiceClient"],
  "@/lib/supabase/client": ["createClient"],
  "@/lib/supabase/bm-client": ["createBmClient"],
  "@/lib/api/auth": ["getAuthenticatedUser"],
  "@supabase/supabase-js": ["createClient"],
  "@supabase/ssr": ["createServerClient", "createBrowserClient"],
};

/** Calls that decide the backend before any legacy access. */
const BACKEND_GATES = new Set([
  "globalBackend",
  "usePlayaosBackend",
  "resolveBackend",
  "assertLegacyBackend",
  "redirectToPlayaosPortal",
  "notFoundUnderPlayaos",
  "hiddenUnderPlayaos",
  "skipCronForPlayaosBackend",
  "goneForPlayaosBackend",
  "publicApplyUnavailable",
]);

/**
 * Files that import a legacy factory without a backend check, and why that is
 * safe under `playaos`. Keep this short: every entry is a path the governing
 * rule trusts without a test proving it.
 */
const ALLOWLIST: Record<string, string> = {
  // Legacy Supabase *Auth* only (no table reads or writes). Under playaos the login
  // page renders PlayaOS sign-in instead of these forms, and an old emailed link
  // that still lands here ends at /auth/playaos/start via resolvePostAuthRedirect (ADR-102).
  "src/app/(auth)/login/actions.ts": "magic-link sign-in; legacy Auth only, ADR-102 hands off to PlayaOS",
  "src/app/(auth)/login/password-actions.ts": "password sign-in/reset email; legacy Auth only, ADR-102 hand-off",
  "src/app/(auth)/auth/verify/actions.ts": "OTP verify; legacy Auth only, ADR-102 hand-off",
  "src/app/(auth)/auth/reset-password/actions.ts": "password update; legacy Auth only, ADR-102 hand-off",
  // Client components rendered only by a page that already decides the backend.
  "src/app/(auth)/login/login-page-content.tsx": "rendered only by login/page.tsx's legacy branch",
  "src/app/(auth)/auth/not-registered/not-registered-content.tsx": "only rendered by a page that 404s under playaos",
  "src/app/(portal)/admin/contacts/use-contacts-query.ts":
    "only used by /admin/contacts (links out under playaos); its API 404s there",
  "src/app/(portal)/member/account/connected-accounts-section.tsx":
    "only rendered by /member/account, which links out under playaos",
  "src/app/(portal)/member/pay-dues/hooks/use-payment-success.ts":
    "only used by the pay-dues wizard; /member/pay-dues links out under playaos",
  "src/app/(public)/account/delete/delete-account-form.tsx":
    "only rendered by /account/delete, which links out under playaos",
  "src/app/(public)/apply/components/apply-google-button.tsx":
    "branches on the server-resolved `backend` prop; builds no legacy client under playaos",
};

/**
 * Flip blockers (PLA-1172): files outside ADR-103 D6 that still reach legacy
 * Supabase with no backend decision. They are NOT safe under playaos. Listed so
 * the guard can stop new ones today; each needs a swap / link-out / hide before
 * the flip, and the list must be empty when `PLAYAOS_BACKEND=playaos` ships.
 * An entry that gains a backend check fails the stale-entry test until removed.
 */
const PENDING_DISPOSITION: Record<string, string> = {};

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : listSourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function parse(path: string): ts.SourceFile {
  return ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
}

function isUseServerModule(source: ts.SourceFile): boolean {
  const [first] = source.statements;
  return (
    !!first &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === "use server"
  );
}

/** Legacy factories this file imports as values, e.g. `@/lib/supabase/server#createClient`. */
function legacyImports(source: ts.SourceFile): string[] {
  const found: string[] = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const factories = LEGACY_FACTORIES[statement.moduleSpecifier.text];
    const clause = statement.importClause;
    if (!factories || !clause || clause.isTypeOnly) continue;
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      found.push(`${statement.moduleSpecifier.text}#*`);
      continue;
    }
    if (!bindings) continue;
    for (const element of bindings.elements) {
      const imported = (element.propertyName ?? element.name).text;
      if (!element.isTypeOnly && factories.includes(imported)) {
        found.push(`${statement.moduleSpecifier.text}#${imported}`);
      }
    }
  }
  return found;
}

function callsBackendGate(source: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : null;
      if (name && BACKEND_GATES.has(name)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function scannedFiles(): string[] {
  const inDirs = SCAN_DIRS.flatMap(listSourceFiles);
  const useServer = listSourceFiles(SRC).filter((path) => !inDirs.includes(path) && isUseServerModule(parse(path)));
  return [...inDirs, ...useServer].sort();
}

const toRepoPath = (path: string): string => relative(ROOT, path).split(sep).join("/");

const files = scannedFiles();
const legacyFiles = files
  .map((path) => {
    const source = parse(path);
    return { path: toRepoPath(path), imports: legacyImports(source), gated: callsBackendGate(source) };
  })
  .filter((file) => file.imports.length > 0);

describe("legacy database guard detection", () => {
  const source = (text: string) => ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true);

  it("flags value imports of a legacy factory, including aliases", () => {
    expect(legacyImports(source('import { createClient } from "@/lib/supabase/server";'))).toEqual([
      "@/lib/supabase/server#createClient",
    ]);
    expect(legacyImports(source('import { createServiceClient as svc } from "@/lib/supabase/server";'))).toEqual([
      "@/lib/supabase/server#createServiceClient",
    ]);
    expect(legacyImports(source('import { getAuthenticatedUser } from "@/lib/api/auth";'))).toEqual([
      "@/lib/api/auth#getAuthenticatedUser",
    ]);
  });

  it("ignores type-only imports and unrelated exports", () => {
    expect(legacyImports(source('import type { SupabaseClient } from "@supabase/supabase-js";'))).toEqual([]);
    expect(legacyImports(source('import { type createClient } from "@/lib/supabase/server";'))).toEqual([]);
    expect(legacyImports(source('import { apiError } from "@/lib/api/auth";'))).toEqual([]);
  });

  it("needs a real call to a backend gate, not a mention", () => {
    expect(callsBackendGate(source("// globalBackend()\nconst x = 1;"))).toBe(false);
    expect(callsBackendGate(source('const s = "assertLegacyBackend";'))).toBe(false);
    expect(callsBackendGate(source('if (globalBackend() === "playaos") {}'))).toBe(true);
    expect(callsBackendGate(source('redirectToPlayaosPortal("/admin/calendar");'))).toBe(true);
  });
});

describe("ADR-103 legacy database guard", () => {
  it("has no unresolved cutover dispositions", () => {
    expect(Object.keys(PENDING_DISPOSITION)).toEqual([]);
  });
  it("scans the request surface", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(legacyFiles.length).toBeGreaterThan(20);
  });

  it("every file reaching a legacy Supabase client makes a backend decision or is listed", () => {
    const ungated = legacyFiles
      .filter((file) => !file.gated && !(file.path in ALLOWLIST) && !(file.path in PENDING_DISPOSITION))
      .map((file) => `${file.path} (${file.imports.join(", ")})`);
    expect(
      ungated,
      "decide the backend (swap / link out / hide, ADR-103) or add a reasoned ALLOWLIST entry; never grow PENDING_DISPOSITION",
    ).toEqual([]);
  });

  it("the allowlist and the pending list do not overlap", () => {
    expect(Object.keys(ALLOWLIST).filter((path) => path in PENDING_DISPOSITION)).toEqual([]);
  });

  it.each([
    ["ALLOWLIST", ALLOWLIST],
    ["PENDING_DISPOSITION", PENDING_DISPOSITION],
  ])("%s entries are live, still legacy and still ungated", (_name, list) => {
    for (const [path, reason] of Object.entries(list)) {
      expect(reason.trim(), `${path} needs a reason`).not.toBe("");
      expect(existsSync(join(ROOT, path)), `${path} no longer exists; drop the entry`).toBe(true);
      const file = legacyFiles.find((candidate) => candidate.path === path);
      expect(file, `${path} no longer imports a legacy client; drop the entry`).toBeDefined();
      expect(file?.gated, `${path} now makes a backend decision; drop the entry`).toBe(false);
    }
  });
});
