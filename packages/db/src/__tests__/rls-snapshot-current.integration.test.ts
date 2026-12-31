/**
 * Integration test: `supabase/rls-snapshot.json` matches what the migrations actually produce.
 *
 * The static audit (`rls-policy-audit.test.ts`) asserts against that committed snapshot rather
 * than against migration text, because the effective policy set is *computed* and cannot be
 * read off the SQL — a catalog-driven `EXECUTE format('ALTER TABLE public.%I ...')` loop
 * enables RLS on a table list that only exists at migration time, and 80 `DROP POLICY`
 * statements retract earlier `CREATE POLICY` statements (PLA-924).
 *
 * That buys accuracy at the cost of a new failure mode: a snapshot that silently goes stale
 * turns the whole audit into theatre. This is the check that makes staleness impossible to
 * miss — it runs the generator's own query against a freshly migrated database and compares
 * byte-for-byte with the committed file.
 *
 * WHY RUNTIME: the comparison is only meaningful against a real database with every migration
 * applied. Run via `pnpm test:rls`; the .husky/pre-push hook runs it when a push touches
 * supabase/migrations/ or packages/db/.
 */

import { captureSnapshot, serializeSnapshot } from "@prokizzle/pg-rls-snapshot";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const hasDb = !!process.env.DATABASE_URL;

if (process.env.REQUIRE_RLS_TESTS && !hasDb) {
  throw new Error(
    "REQUIRE_RLS_TESTS is set but DATABASE_URL is not. scripts/test-rls.sh must provision a database " +
      "before running this suite — a silent skip would report success having verified nothing.",
  );
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const snapshotPath = resolve(repoRoot, "supabase/rls-snapshot.json");

describe.skipIf(!hasDb)("RLS snapshot is current (PLA-924)", () => {
  it("matches the live database byte-for-byte", async () => {
    // Same library and options as `pnpm rls:snapshot`, so the snapshot and its check share one
    // query and one normalizer. Reimplementing either here would let them drift apart, which is
    // the exact class of bug this file exists to prevent.
    const client = postgres(process.env.DATABASE_URL as string, {
      max: 1,
      // The snapshot query raises no notices worth reading; keep them out of the test output.
      onnotice: () => undefined,
    });
    let expected: string;
    try {
      const snapshot = await captureSnapshot((text, params) => client.unsafe(text, params as never[]), {
        schema: "public",
        publications: ["supabase_realtime"],
      });
      expected = serializeSnapshot(snapshot);
    } finally {
      await client.end({ timeout: 5 });
    }
    const committed = readFileSync(snapshotPath, "utf8");

    if (committed !== expected) {
      const committedTables = JSON.parse(committed).tables as Array<{ table: string; policies: unknown[] }>;
      const liveTables = JSON.parse(expected).tables as Array<{ table: string; policies: unknown[] }>;
      const names = (t: typeof committedTables) => new Set(t.map((x) => x.table));
      const added = [...names(liveTables)].filter((t) => !names(committedTables).has(t));
      const removed = [...names(committedTables)].filter((t) => !names(liveTables).has(t));

      expect.fail(
        "supabase/rls-snapshot.json is out of date with the migrations.\n" +
          `  tables: committed ${committedTables.length}, live ${liveTables.length}\n` +
          (added.length ? `  only in database: ${added.join(", ")}\n` : "") +
          (removed.length ? `  only in snapshot: ${removed.join(", ")}\n` : "") +
          "\nRegenerate with: pnpm rls:snapshot",
      );
    }

    expect(committed).toBe(expected);
  });
});
