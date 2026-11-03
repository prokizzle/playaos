import { listScannerTests } from "./scanner-tests.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const selected = listScannerTests();

test("selects guard tests that find their targets by scanning the tree", () => {
  for (const path of [
    "apps/portal/src/__tests__/admin-action-auth-guard.test.ts",
    "src/__tests__/package-namespace-convention.test.ts",
  ]) {
    assert.ok(selected.includes(path), `${path} must run on every pull request`);
  }
});

test("leaves camp suites to their own jobs and selects only test files", () => {
  assert.ok(selected.length > 0);
  for (const path of selected) {
    assert.doesNotMatch(path, /^apps\/(?:wafflecamp|brc-pickleball-club|wafflecamp-mobile)\//);
    assert.match(path, /\.test\.(?:ts|tsx|mts)$/);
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
