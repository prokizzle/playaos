import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const migrationsDir = path.dirname(fileURLToPath(import.meta.url));
// Remote migration history runs 00001–00187, except 00172, which the remote
// project never recorded. We intentionally skip it so no placeholder is created
// or expected for that version — adding one would diverge from remote history.
const HISTORICAL_REMOTE_VERSIONS = Array.from({ length: 187 }, (_, index) => String(index + 1).padStart(5, "0")).filter(
  (version) => version !== "00172",
);
const BASELINE_MIGRATION = "20260420072325_remote_schema.sql";

// Read the migrations directory once and group .sql files by their version prefix.
const filesByVersion = new Map<string, string[]>();
for (const file of readdirSync(migrationsDir)) {
  if (!file.endsWith(".sql")) continue;
  const version = file.split("_", 1)[0];
  const files = filesByVersion.get(version) ?? [];
  files.push(file);
  filesByVersion.set(version, files);
}

describe("Supabase historical migration placeholders", () => {
  it("keeps historical remote migration versions in local migration history", () => {
    expect([...filesByVersion.keys()]).toContain(BASELINE_MIGRATION.split("_", 1)[0]);

    for (const version of HISTORICAL_REMOTE_VERSIONS) {
      expect(filesByVersion.has(version), `missing historical remote migration ${version}`).toBe(true);
    }
  });

  it("documents that historical migration placeholders are covered by the baseline schema", () => {
    for (const version of HISTORICAL_REMOTE_VERSIONS) {
      const placeholderFiles = filesByVersion.get(version) ?? [];

      expect(placeholderFiles, `expected exactly one placeholder file for ${version}`).toHaveLength(1);

      const contents = readFileSync(path.join(migrationsDir, placeholderFiles[0]), "utf8");

      expect(contents).toContain(BASELINE_MIGRATION);
    }
  });
});
