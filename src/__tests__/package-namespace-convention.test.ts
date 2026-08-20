import { describe, expect, it } from "vitest";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * The two package namespaces in this monorepo are not arbitrary, and they are not
 * "UI vs database" — that reading is what made them a documented gotcha. The hyphen
 * encodes **publishability**:
 *
 *   `@playaos/*`  (no hyphen) — publishable to npm  (`private` absent or false)
 *   `@playa-os/*` (hyphen)    — internal only       (`private: true`)
 *
 * Held by every workspace package once `apps/docs` was renamed off `@playaos/docs`
 * (PLA-919), which was the single exception.
 *
 * Why this is a test and not just a line in CLAUDE.md: the convention is only useful
 * if it is reliable. One private package under `@playaos/*` and the rule degrades back
 * to "look it up", which is where it started. It also guards a real mistake — a package
 * that is meant to stay internal but is named as though it ships, then gets published.
 */

const WORKSPACE_DIRS = ["packages", "apps", "services", "examples"] as const;

const PUBLISHABLE_SCOPE = "@playaos/";
const INTERNAL_SCOPE = "@playa-os/";

/**
 * Repo root — walk up until pnpm-workspace.yaml is found, so cwd does not matter.
 *
 * Walks to the filesystem root rather than a fixed number of parents: a bounded walk
 * turns "vitest was invoked from a deeply nested directory" into a confusing failure of
 * this test rather than a missing workspace file. `dirname("/") === "/"`, so the loop
 * still terminates.
 */
function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`Could not locate pnpm-workspace.yaml above ${process.cwd()}`);
    dir = parent;
  }
}

interface WorkspacePackage {
  name: string;
  isPrivate: boolean;
  path: string;
}

function workspacePackages(): WorkspacePackage[] {
  const root = repoRoot();
  const found: WorkspacePackage[] = [];

  for (const workspaceDir of WORKSPACE_DIRS) {
    const base = join(root, workspaceDir);
    if (!existsSync(base)) continue;

    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = join(base, entry.name, "package.json");
      if (!existsSync(manifest)) continue;

      const pkg = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string; private?: boolean };
      if (!pkg.name) continue;
      found.push({
        name: pkg.name,
        isPrivate: pkg.private === true,
        path: `${workspaceDir}/${entry.name}`,
      });
    }
  }

  return found;
}

describe("package namespace convention (PLA-919)", () => {
  const packages = workspacePackages();

  it("finds the workspace packages", () => {
    // Guards the walker itself: a broken glob would make every assertion below vacuous.
    expect(packages.length).toBeGreaterThan(15);
  });

  it("every @playaos/* package is publishable", () => {
    const offenders = packages
      .filter((p) => p.name.startsWith(PUBLISHABLE_SCOPE) && p.isPrivate)
      .map((p) => `${p.name} (${p.path}) is private:true but uses the publishable scope`);

    expect(offenders, `Rename these to ${INTERNAL_SCOPE}…, or drop \`private: true\` if they ship`).toEqual([]);
  });

  it("every @playa-os/* package is internal", () => {
    const offenders = packages
      .filter((p) => p.name.startsWith(INTERNAL_SCOPE) && !p.isPrivate)
      .map((p) => `${p.name} (${p.path}) is publishable but uses the internal scope`);

    expect(offenders, `Rename these to ${PUBLISHABLE_SCOPE}…, or add \`private: true\` if they do not ship`).toEqual(
      [],
    );
  });

  it("every package uses one of the two scopes", () => {
    const offenders = packages
      .filter((p) => !p.name.startsWith(PUBLISHABLE_SCOPE) && !p.name.startsWith(INTERNAL_SCOPE))
      .map((p) => `${p.name} (${p.path})`);

    expect(offenders, `Expected every package to be scoped ${PUBLISHABLE_SCOPE}… or ${INTERNAL_SCOPE}…`).toEqual([]);
  });
});
