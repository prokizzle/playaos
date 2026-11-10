// Which changed paths make .husky/pre-push run the runtime RLS suites (playa-0i3qp.11.36).
//
// The list is derived from scripts/test-rls.sh, so a suite added to the runner is a trigger the
// moment it is added: every test file the runner passes to vitest. The fixed entries are what the
// suites depend on beyond their own files, and SOURCE_TRIGGERS is the source those suites guard.
//
// CLI: `node scripts/ci/rls-trigger-paths.mjs [repo-root]` prints the triggers, one per line;
// `--match [repo-root]` reads changed paths on stdin and prints the ones that trigger the suites.
// A path ending in "/" matches everything under it; any other path matches that file only.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXED_TRIGGERS = [
  // Every policy and SECURITY DEFINER resolver is defined here.
  "supabase/migrations/",
  // The RLS client, the schema, the shared queries and most suites.
  "packages/db/",
  // The suites read the db port from it.
  "supabase/config.toml",
  // The runner and this derivation: which suites run, how the stack starts, what triggers them.
  "scripts/test-rls.sh",
  "scripts/ci/rls-trigger-paths.mjs",
];

// The portal-data lock and event-writability source the integration suites exercise. Kept narrow
// on purpose: there is one local Supabase stack and test:rls runs one push at a time, so making
// every portal-data change a trigger would stall parallel work. Widen it here, nowhere else.
export const SOURCE_TRIGGERS = [
  /^packages\/portal-data\/src\/.+-lock\.ts$/,
  /^packages\/portal-data\/src\/org\/event-writable\.ts$/,
  /^apps\/portal\/src\/lib\/row-event-writable\.ts$/,
  // The canonical-event backfill's lock acquisition (canonical-event-backfill-locks suite).
  /^scripts\/backfill-locks\.ts$/,
  // The per-org report tally the backfill suites read their fixture org's counts from (playa-0i3qp.11.80).
  /^scripts\/backfill-report-by-org\.ts$/,
];

const GROUPS = ["apps", "packages", "services"];

/** Workspace package name → repo-relative directory, for every app, package and service. */
export function workspaceDirs(root) {
  const dirs = new Map();
  for (const group of GROUPS) {
    const groupDir = join(root, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      const manifest = join(groupDir, entry.name, "package.json");
      if (!entry.isDirectory() || !existsSync(manifest)) continue;
      const { name } = JSON.parse(readFileSync(manifest, "utf8"));
      if (name) dirs.set(name, `${group}/${entry.name}`);
    }
  }
  return dirs;
}

/**
 * Repo-relative test files that scripts/test-rls.sh passes to vitest. Comments are ignored and
 * line continuations joined. `pnpm --filter <pkg> exec vitest run` paths are relative to that
 * package; `pnpm exec vitest run` paths are relative to the repo root.
 */
export function suiteFiles(scriptText, packageDirs) {
  const code = scriptText
    .split("\n")
    .map((line) => line.replace(/^\s*#.*$/, ""))
    .join("\n")
    .replace(/\\\n/g, " ");
  const files = [];
  for (const line of code.split("\n")) {
    const match = line.match(/\bpnpm\s+(?:--filter\s+(\S+)\s+)?exec\s+vitest\s+run\s+(.*)$/);
    if (!match) continue;
    const [, pkg, args] = match;
    let base = "";
    if (pkg) {
      base = packageDirs.get(pkg);
      if (!base) throw new Error(`scripts/test-rls.sh runs vitest in an unknown package: ${pkg}`);
    }
    // Splitting on whitespace is only exact for plain words. A quote, escape, variable, glob or
    // substitution would change which paths vitest sees, so refuse it: the hook then runs the
    // suites instead of skipping a change it could not read.
    const unsupported = args.match(/['"\\$`*?[\]{}()<>|;&~]/);
    if (unsupported) {
      throw new Error(
        `scripts/test-rls.sh passes vitest a shell character this parser cannot read (${unsupported[0]}): ${args.trim()}`,
      );
    }
    for (const arg of args.split(/\s+/)) {
      if (/\.test\.[cm]?[jt]sx?$/.test(arg)) files.push(base ? posix.join(base, arg) : arg);
    }
  }
  return files;
}

/** Sorted, de-duplicated trigger paths for the repository at `root` (SOURCE_TRIGGERS apart). */
export function rlsTriggerPaths(root) {
  const script = readFileSync(join(root, "scripts/test-rls.sh"), "utf8");
  return [...new Set([...FIXED_TRIGGERS, ...suiteFiles(script, workspaceDirs(root))])].sort();
}

/** True when a changed repo-relative path matches a trigger path or a SOURCE_TRIGGERS pattern. */
export function isTriggered(path, triggers) {
  return (
    triggers.some((trigger) => (trigger.endsWith("/") ? path.startsWith(trigger) : path === trigger)) ||
    SOURCE_TRIGGERS.some((pattern) => pattern.test(path))
  );
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const match = process.argv[2] === "--match";
  const rootArg = match ? process.argv[3] : process.argv[2];
  const root = resolve(rootArg ?? join(dirname(fileURLToPath(import.meta.url)), "../.."));
  const prefixes = rlsTriggerPaths(root);
  if (match) {
    // Reads changed paths on stdin, prints the ones that trigger the suites.
    const changed = readFileSync(0, "utf8").split("\n").filter(Boolean);
    const hits = changed.filter((path) => isTriggered(path, prefixes));
    if (hits.length) process.stdout.write(`${hits.join("\n")}\n`);
  } else {
    process.stdout.write(`${[...prefixes, ...SOURCE_TRIGGERS.map(String)].join("\n")}\n`);
  }
}
