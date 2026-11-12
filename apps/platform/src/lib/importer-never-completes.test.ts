// @vitest-environment node

import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * Ratchet (playa-0i3qp.11.5.13): the importer run never completes, publishes or archives a camp year.
 * `completeImportedCampYear` has no caller until the operator finalize under Org > Import, and that
 * caller must not live in the run. This fails if any file of the run names it again.
 */
const REPO = resolve(__dirname, "../../../..");

const RUN_ROOTS = [
  "apps/platform/src/app/api/orgs/[orgId]/migration",
  "apps/platform/src/lib",
  "packages/portal-data/src/participation",
];

/** Within the roots, only these files belong to the run. */
const isRunFile = (path: string): boolean =>
  /\.tsx?$/.test(path) &&
  !/\.test\.tsx?$/.test(path) &&
  (path.includes("/migration/") || /\/migration-[^/]+$/.test(path) || /\/import-camp-years[^/]*$/.test(path));

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe("the importer run", () => {
  const files = RUN_ROOTS.flatMap((root) => filesUnder(join(REPO, root)))
    .map((path) => relative(REPO, path))
    .filter(isRunFile);

  it("covers the runner, the execute route and the camp-year import", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "apps/platform/src/lib/migration-runner.ts",
        "apps/platform/src/lib/migration-camp-years.ts",
        "packages/portal-data/src/participation/import-camp-years.ts",
        expect.stringMatching(/^apps\/platform\/src\/app\/api\/orgs\/\[orgId\]\/migration\/execute\/route\.ts$/),
      ]),
    );
  });

  it("never names completeImportedCampYear", () => {
    const callers = files.filter((path) => readFileSync(join(REPO, path), "utf8").includes("completeImportedCampYear"));
    expect(callers).toEqual([]);
  });
});
