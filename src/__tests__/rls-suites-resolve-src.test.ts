import { describe, expect, it } from "vitest";

import fs from "node:fs";
import path from "node:path";

/**
 * Every vitest config that scripts/test-rls.sh runs resolves workspace imports to src
 * (playa-0i3qp.11.51). The script runs suites through `pnpm --filter <pkg> exec vitest`, which loads
 * that package's own config; a config without `resolveWorkspaceSrc` serves `@playa-os/*` from the
 * last `dist` build, so an RLS run can false-fail or false-pass on stale code. A new suite package
 * added to the script cannot quietly rejoin `dist`.
 */

const ROOT = path.resolve(__dirname, "../..");
const SCRIPT = fs.readFileSync(path.join(ROOT, "scripts/test-rls.sh"), "utf8");
const PLUGIN_CALL = /\bresolveWorkspaceSrc\(/;
const CONFIG_NAMES = ["vitest.config.ts", "vitest.config.mts", "vitest.config.js", "vitest.config.mjs"];

/** Workspace package name → directory, for every app, package and service. */
function workspaceDirs(): Map<string, string> {
  const dirs = new Map<string, string>();
  for (const group of ["apps", "packages", "services"]) {
    const groupDir = path.join(ROOT, group);
    if (!fs.existsSync(groupDir)) continue;
    for (const entry of fs.readdirSync(groupDir, { withFileTypes: true })) {
      const manifest = path.join(groupDir, entry.name, "package.json");
      if (!entry.isDirectory() || !fs.existsSync(manifest)) continue;
      const { name } = JSON.parse(fs.readFileSync(manifest, "utf8")) as { name?: string };
      if (name) dirs.set(name, path.join(groupDir, entry.name));
    }
  }
  return dirs;
}

function configOf(dir: string): string | undefined {
  return CONFIG_NAMES.map((name) => path.join(dir, name)).find((file) => fs.existsSync(file));
}

/** The directories whose vitest config the script loads: each `--filter <pkg> exec vitest`, plus root. */
function suiteDirs(): string[] {
  // Strip comments so a commented-out invocation does not count.
  const code = SCRIPT.split("\n")
    .map((line) => line.replace(/^\s*#.*$/, ""))
    .join("\n");
  const dirs = workspaceDirs();
  const found = new Set<string>();
  for (const match of code.matchAll(/pnpm\s+--filter\s+(\S+)\s+exec\s+vitest\b/g)) {
    const name = match[1] ?? "";
    const dir = dirs.get(name);
    if (!dir) throw new Error(`scripts/test-rls.sh filters an unknown package: ${name}`);
    found.add(dir);
  }
  if (/pnpm\s+exec\s+vitest\b/.test(code)) found.add(ROOT);
  return [...found].sort();
}

describe("test:rls suites resolve workspace imports to src (playa-0i3qp.11.51)", () => {
  const dirs = suiteDirs();

  it("finds the suite packages the script runs", () => {
    // db, portal-data and the portal app at least; a parse that matched nothing would pass vacuously.
    expect(dirs.map((dir) => path.relative(ROOT, dir) || ".")).toEqual(
      expect.arrayContaining(["packages/db", "packages/portal-data", "apps/portal"]),
    );
  });

  it.each(dirs.map((dir) => [path.relative(ROOT, dir) || "."]))("%s uses resolveWorkspaceSrc", (rel) => {
    const config = configOf(path.join(ROOT, rel));
    if (!config) throw new Error(`${rel} has no vitest config; vitest would fall back to defaults`);
    expect(fs.readFileSync(config, "utf8")).toMatch(PLUGIN_CALL);
  });
});
