// @vitest-environment node

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * PR B / ADR-095: under `PLAYAOS_BACKEND=playaos` no cron may touch the legacy
 * database. Every handler in every cron route must call
 * `skipCronForPlayaosBackend("cron:<dir>")` right after its auth check, and
 * return its result. A new cron that forgets the guard fails here.
 *
 * Uses the TypeScript AST so comments and formatting cannot fake a call.
 */

const CRON_DIR = join(process.cwd(), "src", "app", "api", "cron");
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

const cronRoutes = readdirSync(CRON_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => readdirSync(join(CRON_DIR, name)).includes("route.ts"))
  .sort();

function exportedHandlers(source: ts.SourceFile): ts.FunctionDeclaration[] {
  return source.statements.filter(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) &&
      !!statement.name &&
      HTTP_METHODS.has(statement.name.text) &&
      !!statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
  );
}

function guardCallArg(statement: ts.Statement): string | null {
  if (!ts.isVariableStatement(statement)) return null;
  for (const declaration of statement.declarationList.declarations) {
    const init = declaration.initializer;
    if (
      init &&
      ts.isCallExpression(init) &&
      ts.isIdentifier(init.expression) &&
      init.expression.text === "skipCronForPlayaosBackend"
    ) {
      const [arg] = init.arguments;
      return arg && ts.isStringLiteral(arg) ? arg.text : "<non-literal>";
    }
  }
  return null;
}

function isAuthStatement(statement: ts.Statement, source: ts.SourceFile): boolean {
  const text = statement.getText(source);
  return text.includes("authorizeCron(") || text.includes('"Unauthorized"') || /^if \(auth\) return auth;$/.test(text);
}

describe("cron PlayaOS backend gate coverage", () => {
  it("finds the cron routes", () => {
    expect(cronRoutes.length).toBeGreaterThanOrEqual(12);
  });

  it("schedules only routes that exist", () => {
    const vercel = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as {
      crons?: { path: string }[];
    };
    const scheduled = (vercel.crons ?? [])
      .map((cron) => cron.path)
      .filter((path) => path.startsWith("/api/cron/"))
      .map((path) => path.slice("/api/cron/".length));
    for (const name of scheduled) {
      expect(cronRoutes).toContain(name);
    }
  });

  it("does not register retired legacy jobs with Vercel", () => {
    const vercel = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as {
      crons?: { path: string }[];
    };
    expect(vercel.crons ?? []).toEqual([]);
  });

  it.each(cronRoutes)("%s calls skipCronForPlayaosBackend after auth in every handler", (name) => {
    const path = join(CRON_DIR, name, "route.ts");
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
    const handlers = exportedHandlers(source);
    expect(handlers.length).toBeGreaterThan(0);

    for (const handler of handlers) {
      const statements = handler.body?.statements ?? ts.factory.createNodeArray<ts.Statement>();
      const guardIndex = statements.findIndex((statement) => guardCallArg(statement) !== null);
      expect(guardIndex, `${name} ${handler.name?.text} never calls skipCronForPlayaosBackend`).toBeGreaterThan(-1);
      expect(guardCallArg(statements[guardIndex])).toBe(`cron:${name}`);

      const authIndex = statements.findIndex((statement) => isAuthStatement(statement, source));
      expect(authIndex, `${name} has no recognizable auth check`).toBeGreaterThan(-1);
      expect(guardIndex, `${name} must authorize before the backend gate`).toBeGreaterThan(authIndex);

      // The very next statement must return the skip response.
      const next = statements[guardIndex + 1];
      expect(next && ts.isIfStatement(next) && next.thenStatement.getText(source).startsWith("return")).toBe(true);

      // Nothing between auth and the gate may do work (only the auth block itself).
      for (const between of statements.slice(authIndex + 1, guardIndex)) {
        expect(isAuthStatement(between, source), `${name}: work before the backend gate`).toBe(true);
      }
    }
  });
});
