import { describe, expect, it } from "vitest";

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * PLA-1149: tsdown's declaration generator used to collapse type-only exports
 * into a trailing `export { SomeType, value }` list, dropping the `type`
 * modifier. A consumer could then `import { SomeType }` (not `import type`) and
 * typecheck, but get a runtime SyntaxError because the `.js` has no such export.
 *
 * Guard: for every published package, any name in a trailing `export { … }`
 * list in a `.d.ts` that is not marked `type` must actually exist as a runtime
 * export in the sibling `.js`. `export { … } from "./x"` lists are skipped —
 * their source is resolved elsewhere.
 *
 * The dist files exist only after `pnpm build:packages` (CI builds them before
 * the unit-test job). When nothing is built the suite is skipped rather than
 * failing a fresh checkout.
 */

const PACKAGES_DIR = resolve(__dirname, "../../packages");

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
}

function publishedDistDts(): string[] {
  if (!existsSync(PACKAGES_DIR)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(PACKAGES_DIR)) {
    const pkgJsonPath = join(PACKAGES_DIR, entry, "package.json");
    if (!existsSync(pkgJsonPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as { name?: string; private?: boolean };
    // Published packages are the no-hyphen @playaos/* namespace.
    if (pkg.private === true || !pkg.name?.startsWith("@playaos/")) continue;
    const distDir = join(PACKAGES_DIR, entry, "dist");
    if (existsSync(distDir)) walk(distDir, files);
  }
  return files.filter((file) => file.endsWith(".d.ts"));
}

/** Names a `.js` file exports at runtime (trailing lists and declarations). */
function runtimeExportNames(js: string): Set<string> {
  const names = new Set<string>();
  const addFromList = (list: string) => {
    for (const raw of list.split(",")) {
      const [first, second] = raw.trim().split(/\s+as\s+/);
      const name = (second ?? first)?.trim();
      if (name) names.add(name);
    }
  };
  for (const m of js.matchAll(/export\s*\{([\s\S]*?)\}\s*(?:from\s*["'][^"']+["'])?\s*;/g)) addFromList(m[1]);
  for (const m of js.matchAll(/export\s+(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  return names;
}

const files = publishedDistDts();

describe.skipIf(files.length === 0)("published .d.ts type-only exports (PLA-1149)", () => {
  it.each(files)("marks type-only exports in %s", (file) => {
    const dts = readFileSync(file, "utf8");
    const jsPath = file.replace(/\.d\.ts$/, ".js");
    const runtime = existsSync(jsPath) ? runtimeExportNames(readFileSync(jsPath, "utf8")) : new Set<string>();

    const missing: string[] = [];
    for (const m of dts.matchAll(/export\s*\{([\s\S]*?)\}\s*;/g)) {
      // Re-export lists carry a `from` clause; their source is resolved elsewhere.
      if (/\bfrom\s*["']/.test(m[0])) continue;
      for (const raw of m[1].split(",")) {
        const token = raw.trim();
        if (!token || token.startsWith("type ")) continue;
        const [first, second] = token.split(/\s+as\s+/);
        const name = (second ?? first)?.trim();
        if (name && !runtime.has(name)) missing.push(name);
      }
    }

    expect(missing, `${file} exports type-only names without the 'type' modifier`).toEqual([]);
  });
});
