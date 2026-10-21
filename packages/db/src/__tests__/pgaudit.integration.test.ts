import postgres from "postgres";
import { describe, expect, it, vi } from "vitest";

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const databaseUrl = process.env.DATABASE_URL;
const localDb = databaseUrl ? ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl).hostname) : false;
const PARAMETER_CANARY = "PLA1145_PRIVATE_PARAMETER_VALUE";
const LITERAL_CANARY = "PLA1145_PRIVATE_LITERAL_VALUE";

// These are the reproducible local stack passwords, never production credentials.
const actors = [
  { name: "postgres", password: "postgres" },
  { name: "rls_client", password: "CHANGE_ME_LOCAL_DEV" },
  { name: "authenticator", password: "postgres" },
];

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const healthSql = readFileSync(resolve(repositoryRoot, "scripts/audit/pgaudit-health.sql"), "utf8");
const migrationSql = readFileSync(
  resolve(repositoryRoot, "supabase/migrations/20261012203242_pla1145_safe_pgaudit_roles.sql"),
  "utf8",
);

describe.skipIf(!localDb)("pgAudit fresh-login settings and safe event payloads (local integration)", () => {
  it("rejects database-specific drift and repairs it at the same precedence", async () => {
    if (!databaseUrl) throw new Error("Local database URL required");
    const client = postgres(databaseUrl, { max: 1, prepare: false, connect_timeout: 5 });
    try {
      // Roll back all role changes even when an assertion fails.
      await client`BEGIN`;
      const [database] = await client`SELECT current_database() AS name`;
      await client.unsafe(
        `ALTER ROLE postgres IN DATABASE "${database.name.replaceAll('"', '""')}" SET pgaudit.log_statement = on`,
      );
      await client`SAVEPOINT unsafe_defaults`;
      await expect(client.unsafe(healthSql)).rejects.toThrow("pgAudit defaults drift");
      await client`ROLLBACK TO SAVEPOINT unsafe_defaults`;
      await client.unsafe(migrationSql);
      await client.unsafe(healthSql);
    } finally {
      await client`ROLLBACK`;
      await client.end();
    }
  });

  it("records write metadata for all application login roles without statement or bind values", async () => {
    if (!databaseUrl) throw new Error("Local database URL required");
    const startedAt = new Date().toISOString();
    const marker = `pla1145_audit_${randomUUID().replaceAll("-", "")}`;
    for (const actor of actors) {
      const url = new URL(databaseUrl);
      url.username = actor.name;
      url.password = actor.password;
      const client = postgres(url.toString(), { max: 1, prepare: false, connect_timeout: 5 });
      try {
        const [settings] = await client`
          SELECT session_user AS actor,
            current_setting('pgaudit.log') AS classes,
            current_setting('pgaudit.log_parameter') AS parameters,
            current_setting('pgaudit.log_statement') AS statements,
            current_setting('pgaudit.log_relation') AS relations,
            current_setting('log_statement') AS core_statements
        `;
        expect(settings.actor).toBe(actor.name);
        expect(
          settings.classes
            .split(",")
            .map((value: string) => value.trim())
            .sort(),
        ).toEqual(["ddl", "role", "write"]);
        expect(settings.parameters).toBe("off");
        expect(settings.statements).toBe("off");
        expect(settings.relations).toBe("on");
        expect(settings.core_statements).toBe("none");
        await client.unsafe(healthSql);
        await client`CREATE TEMP TABLE ${client(marker)} (payload text)`;
        await client`INSERT INTO ${client(marker)} (payload) VALUES (${PARAMETER_CANARY})`;
        // Deliberately use a non-secret literal to catch statement-text leakage too.
        await client.unsafe(`INSERT INTO "${marker}" (payload) VALUES ('${LITERAL_CANARY}')`);
        await client`DROP TABLE ${client(marker)}`;
      } finally {
        await client.end();
      }
    }
    const config = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/config.toml"),
      "utf8",
    );
    // An isolated migration rehearsal must inspect its own container's audit records.
    const project = process.env.SUPABASE_TEST_PROJECT_ID ?? config.match(/^project_id\s*=\s*"([^"]+)"/m)?.[1];
    if (!project || !/^[a-zA-Z0-9_-]+$/.test(project)) throw new Error("Local Supabase project id required");
    await vi.waitFor(
      () => {
        const result = spawnSync("docker", ["logs", `supabase_db_${project}`, "--since", startedAt], {
          encoding: "utf8",
        });
        expect(result.status, "local Postgres logs must be available").toBe(0);
        const logs = result.stdout + result.stderr;
        expect(logs).not.toContain(PARAMETER_CANARY);
        expect(logs).not.toContain(LITERAL_CANARY);
        const writes = logs
          .split("\n")
          .filter((line) => line.includes("AUDIT:") && line.includes("WRITE,INSERT") && line.includes(marker));
        expect(writes.length).toBeGreaterThanOrEqual(actors.length * 2);
      },
      { timeout: 3000 },
    );
  });
});
