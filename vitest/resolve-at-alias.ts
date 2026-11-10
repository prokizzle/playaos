import fs from "node:fs";
import path from "node:path";

/**
 * Resolves the `@/` alias for root Vitest by the importing file (playa-0i3qp.11.35).
 *
 * Each Next app maps `@/` to its own `src/`, and so must the tests. A file under `apps/<app>/`
 * resolves `@/` in `apps/<app>/src` only. Before, every importer tried root `src/` first, so a
 * portal test importing `@/components/member/directory-profile-card` got the root marketing copy
 * and passed against code the portal never runs. Any other importer (root `src/`) keeps the old
 * order: root `src/`, then the app sources.
 */

export const APPS_WITH_AT_ALIAS = ["portal", "platform", "auth"] as const;
const FALLBACK_BASES = ["src", ...APPS_WITH_AT_ALIAS.map((app) => `apps/${app}/src`)];
const SUFFIXES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/** The `src` directories, repo-relative, that `@/` may resolve into for this importer. */
export function atAliasBases(root: string, importer: string | undefined): string[] {
  if (importer) {
    const rel = path.relative(root, importer.split("?")[0] ?? importer).split(path.sep);
    const app = rel[0] === "apps" ? rel[1] : undefined;
    if (app && (APPS_WITH_AT_ALIAS as readonly string[]).includes(app)) return [`apps/${app}/src`];
  }
  return FALLBACK_BASES;
}

/** The absolute file `@/<rel>` resolves to for this importer, or undefined. */
export function resolveAtPath(root: string, id: string, importer: string | undefined): string | undefined {
  if (!id.startsWith("@/")) return undefined;
  const rel = id.slice(2);
  for (const base of atAliasBases(root, importer)) {
    for (const suffix of SUFFIXES) {
      const candidate = path.resolve(root, base, rel + suffix);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // not this candidate
      }
    }
  }
  return undefined;
}

export function resolveAtAlias(root: string) {
  return {
    name: "resolve-at-alias",
    enforce: "pre" as const,
    resolveId(id: string, importer?: string) {
      return resolveAtPath(root, id, importer);
    },
  };
}
