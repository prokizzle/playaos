// @vitest-environment node

import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * Ratchet (playa-0i3qp.11.5.13): the importer run never completes, publishes or archives a camp year.
 * `completeImportedCampYear`'s one caller is the operator finalize under Org > Import
 * ({@link FINALIZE}), which runs under its own lease after the recompute check. This fails if any
 * other file of the run names it, or if any file of the run imports the finalize.
 */
const REPO = resolve(__dirname, "../../../..");

/** The operator finalize: the only file under the roots allowed to call completeImportedCampYear. */
const FINALIZE = "apps/platform/src/lib/migration-finalize.ts";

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

  it("names completeImportedCampYear only in the operator finalize", () => {
    const callers = files.filter((path) => readFileSync(join(REPO, path), "utf8").includes("completeImportedCampYear"));
    expect(callers).toEqual([FINALIZE]);
  });

  it("never imports the operator finalize", () => {
    const importers = files
      .filter((path) => path !== FINALIZE)
      .filter((path) => /from "[^"]*migration-finalize"/.test(readFileSync(join(REPO, path), "utf8")));
    expect(importers).toEqual([]);
  });
});
