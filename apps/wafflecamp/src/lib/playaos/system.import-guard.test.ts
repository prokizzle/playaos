// @vitest-environment node

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

/**
 * ADR-086 / PLA-1188: the org-key-only system client must be unreachable from
 * request code. Only cron and webhook routes — which have no member session —
 * may use it. Everything else, including a facade barrel that tried to
 * re-export it, is flagged.
 *
 * Uses the TypeScript AST rather than a regex so comments, formatting and
 * aliasing cannot slip past it.
 */

const SRC = join(process.cwd(), "src");
const PLAYAOS_DIR = join(SRC, "lib", "playaos");
const ALLOWED_IMPORTER_PREFIXES = [
  `${join(SRC, "app", "api", "cron")}${sep}`,
  `${join(SRC, "app", "api", "webhooks")}${sep}`,
];

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

function isSystemSpecifier(specifier: string, importer: string): boolean {
  return (
    specifier.endsWith("playaos/system") || (importer.startsWith(PLAYAOS_DIR) && /^\.\.?\/system$/.test(specifier))
  );
}

function importsSystemClient(source: string, importer: string): boolean {
  // Cheap pre-filter: only AST-parse files that could possibly reference it.
  if (!source.includes("/system")) return false;

  const file = ts.createSourceFile(importer, source, ts.ScriptTarget.Latest, true);
  let found = false;

  const check = (node: ts.Node | undefined): void => {
    if (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
      if (isSystemSpecifier(node.text, importer)) found = true;
    }
  };

  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      check(node.moduleSpecifier);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      check(node.moduleReference.expression);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      for (const arg of node.arguments) check(arg);
    }

    if (!found) ts.forEachChild(node, visit);
  };

  visit(file);
  return found;
}

describe("system client import guard", () => {
  it("is only imported from cron/webhook routes", () => {
    const offenders = listSourceFiles(SRC)
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .filter((file) => !ALLOWED_IMPORTER_PREFIXES.some((prefix) => file.startsWith(prefix)))
      .filter((file) => importsSystemClient(readFileSync(file, "utf8"), file))
      .map((file) => file.replace(`${process.cwd()}/`, ""));

    expect(offenders).toEqual([]);
  }, 30_000);
});
