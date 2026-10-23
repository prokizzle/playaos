import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

// These modules write legacy tables and are reached only through the camp-settings
// facade, which picks the backend. A top-level "use server" would make every export
// an independently callable Server Action that skips that choice and still writes
// legacy tables under PLAYAOS_BACKEND=playaos.
const LEGACY_WRITERS = [
  "camp-settings-legacy-fees.ts",
  "camp-settings-legacy-logistics.ts",
  "givebutter-catalog-legacy.ts",
  "camp-settings-legacy-cron.ts",
  "camp-settings-legacy-contracts.ts",
  "givebutter-widgets-legacy.ts",
];

const USE_SERVER_DIRECTIVE = /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*\s*["']use server["']/;

describe("legacy camp-settings writers", () => {
  it.each(LEGACY_WRITERS)("%s is not a Server Action module", (file) => {
    const source = readFileSync(join(__dirname, file), "utf8");
    expect(source).not.toMatch(USE_SERVER_DIRECTIVE);
  });
});
