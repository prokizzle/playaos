// Lists root test files that read source from disk instead of importing it.
//
// `vitest --changed` selects tests through the static import graph, so a test that finds its
// targets with readdirSync/readFileSync (auth guards, namespace and migration checks) never
// sees the files it inspects change. Pull-request CI runs these on every PR alongside the
// affected set. A test that reads through a shared helper in a `__tests__` directory (a
// non-test module there that itself reads files, e.g. a `parse(path)` wrapper) is selected too.
// Matching is a text heuristic: a test that reads files through another API is not selected
// and first runs on main, where the full suite runs.
import { discoverCampApps } from "./camp-apps.mjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const FS_READ_PATTERN = String.raw`readdirSync|globSync|readFileSync|statSync|import\.meta\.glob`;
const TEST_FILES = ["*.test.ts", "*.test.tsx", "*.test.mts"];

function grepFiles(cwd, args) {
  try {
    const out = execFileSync("git", ["grep", "-l", ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return out.split("\n").filter(Boolean);
  } catch (error) {
    // git grep exits 1 when nothing matches; any other status is a real failure.
    if (error.status === 1) return [];
    throw error;
  }
}

const isTestFile = (file) => /\.test\.(?:ts|tsx|mts)$/.test(file);

/** Non-test modules in a `__tests__` directory that read files: the shared scanning helpers. */
function scanningHelpers(cwd) {
  const helpers = grepFiles(cwd, ["-E", FS_READ_PATTERN, "--", "*/__tests__/*.ts", "*/__tests__/*.mts"]);
  return helpers.filter((file) => !isTestFile(file) && file.includes("/__tests__/"));
}

/** Test files that import one of `helpers` by its extensionless basename. */
function helperImporters(cwd, helpers, pathspecs) {
  return helpers.flatMap((helper) => {
    const name = helper
      .split("/")
      .pop()
      .replace(/\.m?ts$/, "");
    const specifier = String.raw`from ["'][^"']*/${name}(\.m?[jt]s)?["']`;
    return grepFiles(cwd, ["-E", specifier, "--", ...pathspecs]);
  });
}

export function listScannerTests(cwd = process.cwd()) {
  // Camp apps run their own suites in their own CI step (scripts/ci/camp-suites.mjs).
  const campDirs = discoverCampApps(cwd).map((app) => app.dir);
  const outsideCampApps = (file) => !campDirs.some((dir) => file.startsWith(`${dir}/`));
  const pathspecs = [...TEST_FILES, ...campDirs.map((dir) => `:(exclude,glob)${dir}/**`)];
  const direct = grepFiles(cwd, ["-E", FS_READ_PATTERN, "--", ...pathspecs]);
  const viaHelper = helperImporters(cwd, scanningHelpers(cwd), pathspecs);
  // Post-filter so correctness does not depend on Git's pathspec glob mode.
  return [...new Set([...direct, ...viaHelper])].filter(isTestFile).filter(outsideCampApps).sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = listScannerTests();
  // An empty list would make `pnpm test` run the whole suite, so treat it as a broken selection.
  if (files.length === 0) throw new Error("No scanner tests found; the selection pattern is broken.");
  process.stdout.write(`${files.join("\n")}\n`);
}
