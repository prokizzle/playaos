import { describe, expect, it } from "vitest";

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

/**
 * Test files must be type-checked (playa-0i3qp.11.57).
 *
 * Most packages exclude `*.test.ts` from `tsconfig.json`, so the build does not emit them. When the
 * `typecheck` script runs only that config, `tsc` never sees the tests, and type errors pile up in
 * them unnoticed: 118 in apps/portal, 155 in portal-data and 106 in packages/db before .11.57.
 *
 * This test reads each package's `typecheck` script, finds the configs it runs, and fails when a
 * test file is in none of their file lists. Each list comes from `tsc --showConfig`, which expands
 * `include`, `exclude` and `files` the way the compiler does, so a narrow `include` or an excluded
 * `__tests__` directory counts as much as a `*.test.*` exclude. (TypeScript 7 does not ship the
 * `readConfigFile` / `parseJsonConfigFileContent` API; `--showConfig` prints the same file list.)
 * The fix is a `tsconfig.test.json` that keeps the tests, run from the same script
 * (`tsc --noEmit && tsc --noEmit -p tsconfig.test.json`). The root app counts as a package: CI runs
 * its `typecheck` script in the "Type check root app" step.
 */

/**
 * Packages whose split bead is still open. Remove an entry when its bead closes; the last test
 * fails if an entry is already covered, so the list cannot go stale.
 */
const NOT_YET_COVERED: Readonly<Record<string, string>> = {
  "@playa-os/wafflecamp": "playa-0i3qp.11.57.6",
};

const WORKSPACE_DIRS = ["packages", "apps", "services", "examples"] as const;
const SKIP_DIRS = new Set(["node_modules", "dist", ".next", ".turbo", "coverage", ".expo"]);
const TEST_FILE = /\.test\.tsx?$/;

function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate pnpm-workspace.yaml from ${process.cwd()}`);
}

const TSC = join(repoRoot(), "node_modules", ".bin", "tsc");

/** The root files a tsconfig compiles, as absolute paths: `include`/`exclude`/`files` expanded by tsc. */
function configFileNames(configPath: string): Set<string> {
  const output = execFileSync(TSC, ["-p", configPath, "--showConfig"], { encoding: "utf8" });
  const { files = [] } = JSON.parse(output) as { files?: string[] };
  return new Set(files.map((file) => resolve(dirname(configPath), file)));
}

/** The configs a `typecheck` script hands to tsc: `-p`/`--project` targets, else tsconfig.json. */
function configsFromScript(script: string): string[] {
  return script.split("&&").flatMap((command) => {
    if (!/\btsc\b/.test(command)) return [];
    const project = command.match(/(?:-p|--project)\s+(\S+)/);
    return [project ? project[1] : "tsconfig.json"];
  });
}

function testFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : testFilesIn(join(dir, entry.name));
    return TEST_FILE.test(entry.name) ? [join(dir, entry.name)] : [];
  });
}

/** Test files under `testsDir` that no config in `configs` (relative to `pkgDir`) compiles. */
function uncoveredTests(pkgDir: string, configs: readonly string[], testsDir: string): string[] {
  const compiled = new Set<string>();
  for (const config of configs) {
    const path = join(pkgDir, config);
    if (existsSync(path)) for (const file of configFileNames(path)) compiled.add(file);
  }
  return testFilesIn(join(pkgDir, testsDir))
    .filter((file) => !compiled.has(file))
    .map((file) => relative(pkgDir, file))
    .sort();
}

interface Pkg {
  name: string;
  dir: string;
  configs: string[];
  testsDir: string;
}

function readPkg(root: string, dir: string, testsDir: string): Pkg | null {
  const manifest = join(root, dir, "package.json");
  if (!existsSync(manifest)) return null;
  const parsed = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string; scripts?: Record<string, string> };
  if (!parsed.name) return null;
  return { name: parsed.name, dir, configs: configsFromScript(parsed.scripts?.typecheck ?? ""), testsDir };
}

function packagesWithTests(): Pkg[] {
  const root = repoRoot();
  // The root's own tests live in src/; packages, apps and services are separate packages.
  const pkgs = [readPkg(root, ".", "src")];
  for (const group of WORKSPACE_DIRS) {
    const groupDir = join(root, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (entry.isDirectory()) pkgs.push(readPkg(root, `${group}/${entry.name}`, "."));
    }
  }
  return pkgs.filter((p): p is Pkg => p !== null && testFilesIn(join(root, p.dir, p.testsDir)).length > 0);
}

function uncoveredIn(pkg: Pkg): string[] {
  return uncoveredTests(join(repoRoot(), pkg.dir), pkg.configs, pkg.testsDir);
}

/** A throwaway package: `files` maps paths to contents. */
function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "test-typecheck-guard-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

describe("test files are type-checked (playa-0i3qp.11.57)", () => {
  const packages = packagesWithTests();

  it("finds packages with tests, the root app included", () => {
    // Guards the walker: an empty list would make the checks below pass vacuously.
    expect(packages.map((p) => p.dir)).toEqual(expect.arrayContaining([".", "packages/db", "apps/portal"]));
  });

  it("reads the configs a typecheck script runs", () => {
    expect(configsFromScript("tsc --noEmit")).toEqual(["tsconfig.json"]);
    expect(configsFromScript("tsc --noEmit && tsc --noEmit -p tsconfig.test.json")).toEqual([
      "tsconfig.json",
      "tsconfig.test.json",
    ]);
    expect(configsFromScript("tsc --project tsconfig.app.json")).toEqual(["tsconfig.app.json"]);
    expect(configsFromScript("next lint")).toEqual([]);
  });

  it("every package with tests type-checks them", () => {
    const uncovered = packages
      .filter((p) => !(p.name in NOT_YET_COVERED))
      .flatMap((p) => uncoveredIn(p).map((file) => `${p.name} (${p.dir}): ${file}`));
    expect(
      uncovered,
      "No config this package's typecheck script runs compiles these test files. Add a tsconfig.test.json that keeps them and run it from the same script.",
    ).toEqual([]);
  });

  it("the not-yet-covered list names only packages that are still uncovered", () => {
    const covered = packages.filter((p) => p.name in NOT_YET_COVERED && uncoveredIn(p).length === 0).map((p) => p.name);
    const unknown = Object.keys(NOT_YET_COVERED).filter((name) => !packages.some((p) => p.name === name));
    expect({ covered, unknown }, "Remove these from NOT_YET_COVERED.").toEqual({ covered: [], unknown: [] });
  });

  describe("reads the file list tsc compiles, not the exclude patterns", () => {
    const sources = {
      "src/a.ts": "export const a = 1;\n",
      "src/a.test.ts": "export {};\n",
      "src/lib/b.test.ts": "export {};\n",
      "src/__tests__/c.test.ts": "export {};\n",
    };
    const cases: Array<[string, object, string[]]> = [
      ["a config that keeps every test", {}, []],
      [
        "a *.test.* exclude",
        { exclude: ["**/*.test.ts"] },
        ["src/__tests__/c.test.ts", "src/a.test.ts", "src/lib/b.test.ts"],
      ],
      ["an excluded __tests__ directory", { exclude: ["**/__tests__/**"] }, ["src/__tests__/c.test.ts"]],
      ["a narrow include", { include: ["src/lib/**/*"] }, ["src/__tests__/c.test.ts", "src/a.test.ts"]],
    ];
    it.each(cases)("flags tests hidden by %s", (_label, config, expected) => {
      const dir = fixture({
        ...sources,
        "tsconfig.json": JSON.stringify({ compilerOptions: { noEmit: true }, ...config }),
      });
      try {
        expect(uncoveredTests(dir, ["tsconfig.json"], ".")).toEqual(expected);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("counts a test covered when any config the script runs compiles it", () => {
      const dir = fixture({
        ...sources,
        "tsconfig.json": JSON.stringify({ exclude: ["**/*.test.ts"] }),
        "tsconfig.test.json": JSON.stringify({ include: ["src/**/*.test.ts"] }),
      });
      try {
        expect(uncoveredTests(dir, ["tsconfig.json"], ".")).toHaveLength(3);
        expect(uncoveredTests(dir, ["tsconfig.json", "tsconfig.test.json"], ".")).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
