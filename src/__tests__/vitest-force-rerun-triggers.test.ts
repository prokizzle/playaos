import { describe, expect, it } from "vitest";

import config from "../../vitest.config";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// Vitest matches forceRerunTriggers with its own picomatch, so test against that copy.
const requireFromVitest = createRequire(createRequire(import.meta.url).resolve("vitest/package.json"));
const picomatch = requireFromVitest("picomatch") as (patterns: string[]) => (file: string) => boolean;

// Synthetic dot-free root: picomatch globstar does not traverse dot-prefixed
// directories, so deriving the root from this file's real location (e.g. the
// documented `.worktrees/<slug>/` layout) would make the fixtures depend on
// the checkout location instead of the configured patterns.
const root = "/repo";
const triggers = config.test?.forceRerunTriggers ?? [];
// `vitest run --changed` passes absolute paths from git to the matcher.
// picomatch patterns use "/" separators on every platform.
const matches = (file: string) => picomatch(triggers)(path.join(root, file).replaceAll("\\", "/"));

describe("vitest forceRerunTriggers", () => {
  it.each([
    "package.json",
    "packages/db/package.json",
    "pnpm-lock.yaml",
    "tsconfig.json",
    "apps/portal/tsconfig.build.json",
    "vitest.config.ts",
    "packages/db/vitest.config.ts",
    "apps/brc-pickleball-club/vitest.config.mts",
    "apps/wafflecamp-mobile/vitest.setup.ts",
    "src/test/setup.ts",
    "packages/ui/src/test/setup.ts",
    "vitest/resolve-workspace-src.ts",
  ])("forces the full suite when %s changes", (file) => {
    expect(matches(file)).toBe(true);
  });

  // Every shared helper in vitest/ is imported by the configs, so a new one must force the full suite too.
  it.each(fs.readdirSync(path.resolve(__dirname, "../../vitest")).map((name) => [`vitest/${name}`]))(
    "forces the full suite when shared config helper %s changes",
    (file) => {
      expect(matches(file)).toBe(true);
    },
  );

  it.each([
    "apps/portal/src/app/member/profile/actions.ts",
    "packages/db/src/schema/event-participation.ts",
    "docs/runbooks/canonical-event-migration.md",
  ])("leaves %s to import-graph selection", (file) => {
    expect(matches(file)).toBe(false);
  });
});
