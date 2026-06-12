import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/migrations");

const queueFunctions = ["pgmq_send", "pgmq_read", "pgmq_delete", "pgmq_metrics", "pgmq_metrics_all"] as const;

interface RoleGrants {
  anon: boolean;
  authenticated: boolean;
  public: boolean;
  serviceRole: boolean;
}

const stripLineComments = (sql: string): string => sql.replace(/--.*$/gm, "");

const normalizeSql = (sql: string): string => sql.replace(/"/g, "").replace(/\s+/g, " ").trim().toLowerCase();

const includesRole = (statement: string, role: "anon" | "authenticated" | "public" | "service_role"): boolean => {
  const roleClause = statement.match(/\b(?:to|from)\s+(.+)$/)?.[1] ?? "";
  return new RegExp(`\\b${role}\\b`).test(roleClause);
};

describe("PGMQ wrapper permissions", () => {
  const statements = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .flatMap((name) =>
      stripLineComments(readFileSync(join(migrationsDir, name), "utf8"))
        .split(";")
        .map(normalizeSql),
    );

  it.each(queueFunctions)("keeps %s service-role-only after all migrations", (functionName) => {
    const grants: RoleGrants = { anon: false, authenticated: false, public: false, serviceRole: false };

    const isFunctionStatement = (stmt: string): boolean =>
      new RegExp(`on function (?:public\\.)?${functionName}(?:\\(|\\s|$)`).test(stmt);

    for (const statement of statements) {
      if (!isFunctionStatement(statement)) {
        continue;
      }

      if (statement.startsWith("grant")) {
        if (includesRole(statement, "anon")) grants.anon = true;
        if (includesRole(statement, "authenticated")) grants.authenticated = true;
        if (includesRole(statement, "public")) grants.public = true;
        if (includesRole(statement, "service_role")) grants.serviceRole = true;
      }

      if (statement.startsWith("revoke")) {
        if (includesRole(statement, "anon")) grants.anon = false;
        if (includesRole(statement, "authenticated")) grants.authenticated = false;
        if (includesRole(statement, "public")) grants.public = false;
        if (includesRole(statement, "service_role")) grants.serviceRole = false;
      }
    }

    expect(grants).toEqual({ anon: false, authenticated: false, public: false, serviceRole: true });
  });
});
