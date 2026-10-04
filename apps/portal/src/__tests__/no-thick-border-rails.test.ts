import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Design-rail guard (impeccable critique). A thick colored `border-l-4` /
 * `border-r-4` accent on a container is a templated "slop" tell — it was used as
 * a stand-in for hierarchy in 7 places. The fix is a quiet 1px rule or a tinted
 * panel; a 4px rail should not come back.
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(__dirname, "..");

function listTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTsx(full));
      continue;
    }
    if (entry.name.endsWith(".tsx") && !entry.name.includes(".test.")) out.push(full);
  }
  return out;
}

const THICK_RAIL_RE = /\bborder-[lr]-4\b/;

describe("portal uses no thick border rails as hierarchy (impeccable side-tab)", () => {
  const files = listTsx(SRC);

  it("found the portal surface to scan (guard is not vacuous)", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("no `border-l-4` / `border-r-4` accents remain", () => {
    const offenders = files
      .filter((file) => THICK_RAIL_RE.test(readFileSync(file, "utf8")))
      .map((file) => file.replace(`${SRC}/`, ""));

    expect(offenders).toEqual([]);
  });
});
