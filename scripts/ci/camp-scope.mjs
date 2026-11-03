// Selects which CI suites a pull request needs from its changed paths.
//
// Camp apps (wafflecamp, brc, mobile) consume only published @playaos/* packages and the
// services/api and auth HTTP contracts, so a camp suite runs only when a path touches that camp's
// own app, a package it consumes (directly or transitively), services/api, apps/auth, or shared
// tooling/config.
// Core runs for every non-documentation path outside the camp apps.
//
// Fail-safe: empty, malformed or unrecognised input selects everything.

const CAMP_APP_DIRS = {
  "apps/wafflecamp/": "wafflecamp",
  "apps/brc-pickleball-club/": "brc",
  "apps/wafflecamp-mobile/": "mobile",
};

// Workspace packages each camp resolves, including transitive @playaos/* dependencies.
// camp-scope.test.mjs fails if this drifts from the camps' package.json files.
export const CAMP_PACKAGE_CONSUMERS = {
  "api-client": ["wafflecamp", "brc"],
  react: ["brc"],
  ui: ["wafflecamp", "brc"],
  "ui-default": ["wafflecamp", "brc"],
  "ui-kit": ["wafflecamp", "brc"],
};

// Individual files a camp's own tooling reaches outside its declared dependencies.
// camp-scope.test.mjs fails if a camp config references a packages/ path missing here.
export const CAMP_FILE_CONSUMERS = {
  // brc's vitest.config.mts aliases `server-only` to this shim.
  "packages/portal-infra/src/__test-shims__/server-only.ts": ["brc"],
};

// Paths every camp depends on: the HTTP contracts (the API and auth.playaos.app OAuth), CI itself.
const SHARED_PREFIXES = ["services/api/", "apps/auth/", ".github/", "scripts/ci/"];

// Top-level directories whose changes are core-only. Anything else is unrecognised.
const CORE_ROOTS = new Set([
  "apps",
  "packages",
  "services",
  "src",
  "supabase",
  "e2e",
  "context",
  "docs",
  "lambda",
  "data",
  "public",
  "legal",
  "scripts",
]);

function allScope() {
  return { core: true, wafflecamp: true, brc: true, mobile: true };
}

// A repo-relative path has only real segments: an empty, "." or ".." segment means a malformed
// files list, which must select everything rather than be misclassified (packages//ui -> core).
function isInvalid(path) {
  if (typeof path !== "string" || !path || path.startsWith("/")) return true;
  return path.split("/").some((segment) => segment === "" || segment === "." || segment === "..");
}

function isDocumentation(path) {
  return /^docs\/|\.md$/.test(path);
}

// Returns the suites a single path selects (e.g. ["core"], ["wafflecamp"], ["core", "brc"]), or "all".
function classify(path) {
  for (const [prefix, camp] of Object.entries(CAMP_APP_DIRS)) if (path.startsWith(prefix)) return [camp];

  // Root-level files are workspace config (package.json, pnpm-lock.yaml, tsconfig, biome...).
  if (!path.includes("/")) return "all";
  if (SHARED_PREFIXES.some((prefix) => path.startsWith(prefix))) return "all";

  if (Object.hasOwn(CAMP_FILE_CONSUMERS, path)) return ["core", ...CAMP_FILE_CONSUMERS[path]];

  const segments = path.split("/");
  const [root, name] = segments;
  // Files directly under packages/ (tsconfig.base.json) are config the published packages extend.
  if (root === "packages" && segments.length === 2) return "all";
  if (root === "packages" && Object.hasOwn(CAMP_PACKAGE_CONSUMERS, name))
    return ["core", ...CAMP_PACKAGE_CONSUMERS[name]];
  return CORE_ROOTS.has(root) ? ["core"] : "all";
}

export function selectScope(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return allScope();
  const scope = { core: false, wafflecamp: false, brc: false, mobile: false };
  for (const path of paths) {
    if (isInvalid(path)) return allScope();
    if (isDocumentation(path)) continue;
    const selected = classify(path);
    if (selected === "all") return allScope();
    for (const suite of selected) scope[suite] = true;
  }
  return scope;
}
