// Selects which CI suites a pull request needs from its changed paths.
//
// Camp consumer apps (scripts/ci/camp-apps.mjs) consume only published @playaos/* packages and the
// services/api and auth HTTP contracts, so a camp suite runs only when a path touches that camp's
// own app, a package it consumes (directly or transitively), a file its config reaches, services/api,
// apps/auth, or shared tooling/config.
// Core runs for every non-documentation path outside the camp apps.
//
// The camps are discovered from disk: a checkout without a given camp app has no suite for it, and
// a path under a missing camp's directory (a PR that deletes it) selects core.
//
// Result: `{ core: boolean, camps: string[] }`, where `camps` lists the selected camp scopes.
// Fail-safe: empty, malformed or unrecognised input selects everything that is present.
import { campRegistry } from "./camp-apps.mjs";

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

function allScope(registry) {
  return { core: true, camps: registry.apps.map((app) => app.scope) };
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

function campAppOf(path, registry) {
  return registry.apps.find((app) => path.startsWith(`${app.dir}/`));
}

// Returns the suites a single path selects (e.g. ["core"], ["site"], ["core", "site"]), or "all".
function classify(path, registry) {
  const app = campAppOf(path, registry);
  if (app) return [app.scope];

  // Root-level files are workspace config (package.json, pnpm-lock.yaml, tsconfig, biome...).
  if (!path.includes("/")) return "all";
  if (SHARED_PREFIXES.some((prefix) => path.startsWith(prefix))) return "all";

  for (const [target, camps] of Object.entries(registry.fileConsumers)) {
    if (path === target || path.startsWith(`${target}/`)) return ["core", ...camps];
  }

  const segments = path.split("/");
  const [root, name] = segments;
  // Files directly under packages/ (tsconfig.base.json) are config the published packages extend.
  if (root === "packages" && segments.length === 2) return "all";
  // Object.hasOwn: names like toString or constructor must not be read as consumer lists.
  if (root === "packages" && Object.hasOwn(registry.packageConsumers, name))
    return ["core", ...registry.packageConsumers[name]];
  return CORE_ROOTS.has(root) ? ["core"] : "all";
}

export function selectScope(paths, registry = campRegistry()) {
  if (!Array.isArray(paths) || paths.length === 0) return allScope(registry);
  let core = false;
  const camps = new Set();
  for (const path of paths) {
    if (isInvalid(path)) return allScope(registry);
    if (isDocumentation(path)) continue;
    const selected = classify(path, registry);
    if (selected === "all") return allScope(registry);
    for (const suite of selected) {
      if (suite === "core") core = true;
      else camps.add(suite);
    }
  }
  // Registry order, so the output is stable.
  return { core, camps: registry.apps.map((app) => app.scope).filter((scope) => camps.has(scope)) };
}

// Documentation files the root source scanners read as inputs. scripts/canonical-event-consumer-inventory.ts
// checks the consumer inventory against both TSVs, so a PR that edits only one of them still needs
// the scanners. camp-scope.test.mjs fails if this drifts from the script's INVENTORY_PATH and
// SCHEMA_INVENTORY_PATH.
export const SCANNER_DOC_INPUTS = [
  "docs/plans/canonical-event-consumer-inventory.tsv",
  "docs/plans/canonical-event-schema-inventory.tsv",
];

/**
 * Whether a pull request needs the root tests that read source from disk (scripts/ci/scanner-tests.mjs).
 *
 * Those scanners (the canonical-event consumer inventory, the namespace and guard ratchets) read
 * camp app files too, so a camp-only PR runs them even though it selects no core suite
 * (playa-0i3qp.11.135). They run whenever core runs, for any camp app path, and for an edit to a
 * scanner's documentation input. A PR of other documentation only, camp Markdown included, still
 * skips them.
 * Fail-safe: empty, malformed or unrecognised input selects them.
 */
export function selectsScannerTests(paths, registry = campRegistry()) {
  if (selectScope(paths, registry).core) return true;
  // Documentation inside a camp app (a README) is read by no scanner, so it stays docs-only (#2523 review).
  const isCampSource = (path) => !isDocumentation(path) && campAppOf(path, registry) !== undefined;
  return paths.some((path) => isCampSource(path) || SCANNER_DOC_INPUTS.includes(path));
}
