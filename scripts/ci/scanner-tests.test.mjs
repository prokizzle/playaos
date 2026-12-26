import { discoverCampApps } from "./camp-apps.mjs";
import { listScannerTests } from "./scanner-tests.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const selected = listScannerTests();

test("selects guard tests that find their targets by scanning the tree", () => {
  for (const path of [
    "apps/portal/src/__tests__/admin-action-auth-guard.test.ts",
    "src/__tests__/package-namespace-convention.test.ts",
    "src/__tests__/legacy-camp-year-authority.test.ts",
    // Reads the tree only through legacy-camp-year-modules' parse(), so it is selected by the helper.
    "src/__tests__/active-year-wrapper-closure.test.ts",
    // Runs scripts/canonical-event-consumer-inventory.ts --check, which scans the camp apps too.
    "src/__tests__/canonical-event-consumer-inventory.test.ts",
  ]) {
    assert.ok(selected.includes(path), `${path} must run on every pull request`);
  }
});

test("leaves camp suites to their own jobs and selects only test files", () => {
  assert.ok(selected.length > 0);
  const campDirs = discoverCampApps().map((app) => app.dir);
  for (const path of selected) {
    for (const dir of campDirs) assert.ok(!path.startsWith(`${dir}/`), `${path} belongs to camp app ${dir}`);
    assert.match(path, /\.test\.(?:ts|tsx|mts)$/);
  }
});

test("selects a test that reads files only through a scanning helper in __tests__", () => {
  const repo = mkdtempSync(join(tmpdir(), "scanner-tests-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
    mkdirSync(join(repo, "src/__tests__"), { recursive: true });
    const write = (path, text) => writeFileSync(join(repo, path), text);
    write(
      "src/__tests__/scan-helper.ts",
      'import { readFileSync } from "node:fs";\nexport const parse = (p) => readFileSync(p);\n',
    );
    write("src/__tests__/pure-helper.ts", "export const add = (a, b) => a + b;\n");
    write("src/__tests__/guard.test.ts", 'import { parse } from "./scan-helper";\n');
    write("src/__tests__/plain.test.ts", 'import { add } from "./pure-helper";\n');
    // A camp app's own scanning test runs in its own suite; an unmarked app's runs here.
    for (const [dir, marker] of [
      ["apps/site", { scope: "site", kind: "web" }],
      ["apps/portal", undefined],
    ]) {
      mkdirSync(join(repo, dir), { recursive: true });
      write(
        `${dir}/package.json`,
        JSON.stringify({
          name: `@playa-os/${dir.slice(5)}`,
          private: true,
          playaos: marker && { campConsumer: marker },
        }),
      );
      write(`${dir}/scan.test.ts`, 'import { readFileSync } from "node:fs";\nreadFileSync("x");\n');
    }
    execFileSync("git", ["add", "."], { cwd: repo });
    assert.deepEqual(listScannerTests(repo), ["apps/portal/scan.test.ts", "src/__tests__/guard.test.ts"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("returns an empty list instead of throwing when git grep matches nothing", () => {
  const repo = mkdtempSync(join(tmpdir(), "scanner-tests-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
    assert.deepEqual(listScannerTests(repo), []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
