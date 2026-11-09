/**
 * Shared by the root vitest.config.ts and every package config that scripts/test-rls.sh drives
 * (packages/db, packages/portal-data, apps/portal). Those suites run through
 * `pnpm --filter <pkg> exec vitest`, so they load the package's own config, not the root one;
 * without this plugin they resolved `@playa-os/db` to its last `dist` build and could false-fail or
 * false-pass on stale code (playa-0i3qp.11.51). src/__tests__/rls-suites-resolve-src.test.ts fails
 * when a config that test-rls.sh runs stops using it.
 */

import fs from "node:fs";
import path from "node:path";

/**
 * Maps a `./dist/foo.js` export target back to the `./src/foo.ts` that produced it, for the
 * published `@playaos/*` packages whose `exports` name no source path at all (their `types` points
 * at a `.d.ts` in `dist`, because external consumers install without `src`). Returns null unless a
 * source file is actually there, so a wrong guess never becomes a silent redirect.
 */
function distToSrc(pkgDir: string, target: string): string | null {
  if (!target.startsWith("./dist/")) return null;
  const stem = target.replace(/^\.\/dist\//, "./src/").replace(/\.(d\.ts|js|cjs|mjs)$/, "");
  for (const ext of [".ts", ".tsx"]) {
    if (fs.existsSync(path.resolve(pkgDir, stem + ext))) return stem + ext;
  }
  return null;
}

/**
 * Routes workspace-package imports to their TypeScript source (PLA-1047).
 *
 * Most `packages/*` declare `exports` as `{ types: "./src/…", default: "./dist/…" }`. Node — and so
 * Vitest — takes the `default` branch, which means a test validates the PREVIOUS build: edit a
 * package source, re-run the test, and it passes against stale code with nothing to say it did. It
 * also breaks mutation-testing, the one technique that proves a guard actually guards.
 *
 * The mapping is derived from each package's own `exports` rather than hand-listed, because a
 * hand-list goes stale silently — exactly the failure mode above. `@playa-os/db` alone publishes 40
 * subpaths, and `./schema` points at `src/schema/schema.ts`, not an index, so neither a prefix
 * alias nor a directory alias can express it.
 *
 * Wildcard keys are skipped: only packages that already resolve to `src` use them.
 */
export function resolveWorkspaceSrc(repoRoot: string) {
  const map = new Map<string, string>();
  const packagesDir = path.resolve(repoRoot, "packages");
  for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifest = path.join(packagesDir, entry.name, "package.json");
    if (!fs.existsSync(manifest)) continue;
    const pkgDir = path.dirname(manifest);
    const pkg = JSON.parse(fs.readFileSync(manifest, "utf8"));
    if (!pkg.name || typeof pkg.exports !== "object" || pkg.exports === null) continue;

    for (const [key, value] of Object.entries<unknown>(pkg.exports)) {
      if (key.includes("*")) continue;
      // A conditions object, a bare string, or an array of either.
      const candidates = (Array.isArray(value) ? value : [value]).flatMap((entry) =>
        typeof entry === "string"
          ? [entry]
          : entry && typeof entry === "object"
            ? [(entry as Record<string, unknown>).types, (entry as Record<string, unknown>).default].filter(
                (v): v is string => typeof v === "string",
              )
            : [],
      );
      const source =
        candidates.find((c) => c.startsWith("./src/") && fs.existsSync(path.resolve(pkgDir, c))) ??
        candidates.map((c) => distToSrc(pkgDir, c)).find((c): c is string => c !== null);
      if (!source) continue;

      const specifier = key === "." ? pkg.name : `${pkg.name}/${key.slice(2)}`;
      map.set(specifier, path.resolve(pkgDir, source));
    }
  }

  return {
    name: "resolve-workspace-src",
    enforce: "pre" as const,
    resolveId(id: string) {
      return map.get(id);
    },
  };
}
