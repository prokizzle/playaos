// One @sentry/core behind every Sentry SDK the platform runtime loads (playa-tfwpo). Sentry keeps its
// client on a globalThis carrier keyed by the @sentry/core version. services/api initialises
// @sentry/node, while portal-infra's logError (imported by portal-data job code) calls
// @sentry/nextjs. While both resolve the same @sentry/core, job errors reach the client
// @sentry/node set up. If they drift apart, captureException finds no client and the error is
// dropped without any failure.
//
// This is deliberately NOT "one @sentry/core in pnpm-lock.yaml". The lockfile carries several cores
// on purpose, and a whole-lockfile check fails on main. Do not widen it back. Checked importers
// (they share a process with services/api or portal-infra code): the root app, apps/auth,
// apps/platform, apps/portal, packages/portal-infra, services/api. Excluded:
// - apps/wafflecamp and apps/brc-pickleball-club: camp sites released and deployed independently
//   (ADR-120), so they can sit on another Sentry major in their own process.
// - apps/wafflecamp-mobile: @sentry/react-native pins its own @sentry/core.
// - sanity: pulls @sentry/react 8.x transitively, and it never loads in these runtimes.
// Dependabot's `sentry` group (minor/patch) bumps every @sentry/* package in one PR to keep this
// passing; majors fall through to per-package PRs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");

/** Importers whose Sentry SDKs share a process with services/api or portal-infra code. */
const SHARED_RUNTIME_IMPORTERS = [
  ".",
  "apps/auth",
  "apps/platform",
  "apps/portal",
  "packages/portal-infra",
  "services/api",
];

/** Direct @sentry/* dependencies of one importer, as `name@version`. */
function directSentryDeps(lines, importer) {
  const start = lines.indexOf(`  ${importer}:`);
  assert.notEqual(start, -1, `importer ${importer} not found in pnpm-lock.yaml`);
  const deps = [];
  let name = null;
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}\S/.test(line) || line === "packages:") break;
    const dep = line.match(/^ {6}'?(@sentry\/[^':]+)'?:$/);
    if (dep) {
      name = dep[1];
      continue;
    }
    const version = line.match(/^ {8}version: ([^(\s]+)/);
    if (version && name) deps.push(`${name}@${version[1]}`);
    if (/^ {6}\S/.test(line)) name = null;
  }
  return deps;
}

/** The @sentry/core version a resolved Sentry package depends on (itself for @sentry/core). */
function coreVersionOf(lines, snapshotsStart, pkg) {
  if (pkg.startsWith("@sentry/core@")) return pkg.slice("@sentry/core@".length);
  const header = lines.findIndex(
    (line, i) => i > snapshotsStart && (line.startsWith(`  '${pkg}':`) || line.startsWith(`  '${pkg}(`)),
  );
  assert.notEqual(header, -1, `snapshot for ${pkg} not found in pnpm-lock.yaml`);
  for (const line of lines.slice(header + 1)) {
    if (/^ {2}\S/.test(line)) break;
    const core = line.match(/^ {6}'@sentry\/core': ([^(\s]+)/);
    if (core) return core[1];
  }
  assert.fail(`${pkg} has no @sentry/core dependency in pnpm-lock.yaml`);
}

test("the platform runtime's Sentry SDKs resolve exactly one @sentry/core version", () => {
  const lines = readFileSync(resolve(root, "pnpm-lock.yaml"), "utf8").split("\n");
  const snapshotsStart = lines.indexOf("snapshots:");
  const byCore = new Map();
  for (const importer of SHARED_RUNTIME_IMPORTERS) {
    for (const pkg of directSentryDeps(lines, importer)) {
      const core = coreVersionOf(lines, snapshotsStart, pkg);
      byCore.set(core, [...(byCore.get(core) ?? []), `${importer}: ${pkg}`]);
    }
  }
  assert.ok(byCore.size > 0, "no direct Sentry dependency found; the importer list is stale");
  const found = [...byCore].map(([core, users]) => `@sentry/core ${core} <- ${users.join(", ")}`).join("\n");
  assert.equal(byCore.size, 1, `expected one @sentry/core version, found:\n${found}`);
});
