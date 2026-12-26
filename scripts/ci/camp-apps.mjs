// Discovers the camp consumer apps in this checkout.
//
// A camp consumer app is a workspace app under apps/ that consumes only published @playaos/*
// packages and the services/api and auth HTTP contracts (ADR-120). Each one marks itself in its own
// package.json:
//
//   "playaos": { "campConsumer": { "scope": "<scope>", "kind": "web" | "native" } }
//
// The registry is built from what is on disk, so a checkout without a given camp app (the public
// repository, or a PR that deletes one) simply has no entry for it: CI selection, local verify and
// the boundary tests then select nothing for it rather than failing on a missing directory.
//
// A malformed marker throws. Callers that select suites treat a throw as "select everything".
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const SCOPE_PATTERN = /^[a-z][a-z0-9-]*$/;
const KINDS = new Set(["web", "native"]);
const DEPENDENCY_SECTIONS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
// Config files whose relative paths reach outside the app (aliases, shims, extended tsconfigs).
const CONFIG_FILE = /^(?:vitest|vite|next|metro|babel)\.config\.|^tsconfig.*\.json$/;
const OUTSIDE_REFERENCE = /(?:\.\.\/)+((?:packages|services)\/[\w./@-]+)/g;

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read ${path}: ${error.message}`);
  }
}

function validateMarker(dir, manifest) {
  const marker = manifest.playaos?.campConsumer;
  const where = `${dir}/package.json playaos.campConsumer`;
  if (marker === null || typeof marker !== "object" || Array.isArray(marker))
    throw new Error(`${where} must be an object`);
  if (typeof marker.scope !== "string" || !SCOPE_PATTERN.test(marker.scope))
    throw new Error(`${where}.scope must match ${SCOPE_PATTERN}`);
  if (!KINDS.has(marker.kind)) throw new Error(`${where}.kind must be "web" or "native"`);
  if (manifest.private !== true) throw new Error(`${dir} is a camp consumer app, so it must be private`);
  if (typeof manifest.name !== "string" || !manifest.name.startsWith("@playa-os/"))
    throw new Error(`${dir} is a camp consumer app, so its name must be in the internal @playa-os/* namespace`);
  return { scope: marker.scope, kind: marker.kind, dir, name: manifest.name };
}

/** The camp consumer apps under `root`/apps, sorted by scope. */
export function discoverCampApps(root = REPO_ROOT) {
  const appsDir = join(root, "apps");
  if (!existsSync(appsDir)) return [];
  const apps = [];
  for (const entry of readdirSync(appsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = join(appsDir, entry.name, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = readJson(manifestPath);
    if (manifest.playaos?.campConsumer === undefined) continue;
    apps.push(validateMarker(`apps/${entry.name}`, manifest));
  }
  const seen = new Map();
  for (const app of apps) {
    if (seen.has(app.scope))
      throw new Error(`Camp scope "${app.scope}" is claimed by ${seen.get(app.scope)} and ${app.dir}`);
    seen.set(app.scope, app.dir);
  }
  return apps.sort((a, b) => a.scope.localeCompare(b.scope));
}

function workspaceDependencies(manifest) {
  // Each section separately: a semver peer range must not hide the same package's workspace link.
  const names = DEPENDENCY_SECTIONS.flatMap((section) =>
    Object.entries(manifest[section] ?? {})
      .filter(([, version]) => String(version).startsWith("workspace:"))
      .map(([name]) => name),
  );
  return [...new Set(names)];
}

function packageDirsByName(root) {
  const packagesDir = join(root, "packages");
  if (!existsSync(packagesDir)) return new Map();
  const byName = new Map();
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    const manifestPath = join(packagesDir, entry.name, "package.json");
    if (entry.isDirectory() && existsSync(manifestPath)) byName.set(readJson(manifestPath).name, entry.name);
  }
  return byName;
}

/**
 * Workspace packages (by directory under packages/) each camp resolves, transitively over
 * `workspace:` dependencies: `{ "ui-kit": ["scope-a", "scope-b"], ... }`.
 */
export function campPackageConsumers(root, apps) {
  const byName = packageDirsByName(root);
  const consumers = {};
  for (const app of apps) {
    const pending = workspaceDependencies(readJson(join(root, app.dir, "package.json")));
    const seen = new Set();
    while (pending.length > 0) {
      const name = pending.pop();
      const dir = byName.get(name);
      if (!dir) throw new Error(`${app.dir} depends on ${name}, which is not a workspace package under packages/`);
      if (seen.has(dir)) continue;
      seen.add(dir);
      pending.push(...workspaceDependencies(readJson(join(root, "packages", dir, "package.json"))));
    }
    for (const dir of seen) consumers[dir] = [...(consumers[dir] ?? []), app.scope];
  }
  return consumers;
}

/**
 * Paths under packages/ or services/ that a camp's own config files reach by relative path, outside
 * its declared dependencies (a test shim aliased in vitest.config, an extended tsconfig):
 * `{ "packages/x/src/shim.ts": ["scope"] }`. A key may name a file or a directory.
 */
export function campFileConsumers(root, apps) {
  const consumers = {};
  for (const app of apps) {
    const appDir = join(root, app.dir);
    for (const name of readdirSync(appDir).filter((file) => CONFIG_FILE.test(file))) {
      const text = readFileSync(join(appDir, name), "utf8");
      for (const [, path] of text.matchAll(OUTSIDE_REFERENCE)) {
        const key = path.replace(/\/+$/, "");
        if (!consumers[key]?.includes(app.scope)) consumers[key] = [...(consumers[key] ?? []), app.scope];
      }
    }
  }
  return consumers;
}

/** Everything selection needs: the apps and what each one consumes outside its own directory. */
export function buildCampRegistry(root = REPO_ROOT) {
  const apps = discoverCampApps(root);
  return {
    apps,
    packageConsumers: campPackageConsumers(root, apps),
    fileConsumers: campFileConsumers(root, apps),
  };
}

const registryCache = new Map();
/** buildCampRegistry, cached per root for the life of the process. */
export function campRegistry(root = REPO_ROOT) {
  if (!registryCache.has(root)) registryCache.set(root, buildCampRegistry(root));
  return registryCache.get(root);
}
