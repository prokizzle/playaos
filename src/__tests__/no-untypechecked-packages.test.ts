import { describe, expect, it } from "vitest";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/**
 * CI type-checks the workspace with `pnpm -r typecheck` (`.github/workflows/ci.yml`),
 * which runs a package's `typecheck` script — and silently skips any package that
 * does not declare one. That skip is invisible: `pnpm -r` exits 0 either way.
 *
 * That is exactly how PLA-1022 happened. The previous CI step named 11 packages by
 * hand while 12 more went unchecked, including `portal-ui` (the whole component
 * tree) and `portal-data` (domain logic per ADR-054). A stack of PRs each importing
 * a module the next one created reached main because nothing type-checked portal-ui.
 *
 * Moving to `-r` fixes the hand-maintained-list half. This test fixes the other
 * half: a new package that ships without a `typecheck` script would rejoin the
 * blind spot, and nothing else would notice.
 */

const WORKSPACE_DIRS = ["packages", "apps", "services", "examples"] as const;

/** Repo root — walk up until pnpm-workspace.yaml is found, so cwd does not matter. */
function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate pnpm-workspace.yaml from ${process.cwd()}`);
}

interface Pkg {
  dir: string;
  name: string;
  hasTsconfig: boolean;
  hasTypecheck: boolean;
}

function workspacePackages(): Pkg[] {
  const root = repoRoot();
  const pkgs: Pkg[] = [];
  for (const group of WORKSPACE_DIRS) {
    const groupDir = resolve(root, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = join(groupDir, entry.name);
      const manifest = join(dir, "package.json");
      // An untracked build-artifact leftover has no package.json — skip rather
      // than fail, so a stale working tree does not break the suite.
      if (!existsSync(manifest)) continue;
      const parsed = JSON.parse(readFileSync(manifest, "utf8")) as {
        name?: string;
        scripts?: Record<string, string>;
      };
      if (!parsed.name) continue;
      pkgs.push({
        dir: `${group}/${entry.name}`,
        name: parsed.name,
        hasTsconfig: existsSync(join(dir, "tsconfig.json")),
        hasTypecheck: Boolean(parsed.scripts?.typecheck),
      });
    }
  }
  return pkgs;
}

describe("workspace typecheck coverage (PLA-1022)", () => {
  const packages = workspacePackages();

  it("finds the workspace", () => {
    // Guards the walker itself: a bad root or glob would make every assertion
    // below vacuously pass over an empty list. Anchored on package identity
    // rather than a count, so reorganising or trimming the workspace does not
    // fail this — only a walker that stopped finding anything does.
    const names = packages.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["@playa-os/db", "@playa-os/portal", "@playa-os/portal-ui"]));
  });

  it("every TypeScript package declares a typecheck script", () => {
    const missing = packages.filter((p) => p.hasTsconfig && !p.hasTypecheck).map((p) => `${p.name} (${p.dir})`);

    expect(
      missing,
      `These packages have a tsconfig.json but no "typecheck" script, so \`pnpm -r typecheck\` in CI skips them silently. Add \`"typecheck": "tsc --noEmit"\` to each.`,
    ).toEqual([]);
  });

  it("only packages without TypeScript are exempt", () => {
    // The complement of the rule above, asserted explicitly so the exemption
    // stays a deliberate, reviewed list rather than an accident. No package is
    // exempt today (apps/docs stopped being a package when Mintlify retired).
    const exempt = packages.filter((p) => !p.hasTsconfig).map((p) => p.name);
    expect(exempt).toEqual([]);
  });
});
