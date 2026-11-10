// Guards the pre-push RLS trigger list against the real repository (playa-0i3qp.11.36): every file
// scripts/test-rls.sh runs is a trigger, and the lock-source patterns still match real files.

import { isTriggered, rlsTriggerPaths, SOURCE_TRIGGERS, suiteFiles, workspaceDirs } from "./rls-trigger-paths.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPT = readFileSync(join(ROOT, "scripts/test-rls.sh"), "utf8");
const files = suiteFiles(SCRIPT, workspaceDirs(ROOT));
const triggers = rlsTriggerPaths(ROOT);
const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);

test("reads every vitest suite file scripts/test-rls.sh runs", () => {
  // Each `vitest run` block in the runner, by its package.
  for (const pkg of ["@playa-os/db", "@playa-os/portal-data", "@playa-os/portal"]) {
    const dir = workspaceDirs(ROOT).get(pkg);
    assert.ok(
      files.some((file) => file.startsWith(`${dir}/`)),
      `no suite read for ${pkg}`,
    );
  }
  assert.ok(
    files.some((file) => file.startsWith("services/api/")),
    "no root-run suite read",
  );
});

test("every file scripts/test-rls.sh runs exists and triggers the hook", () => {
  for (const file of files) {
    assert.ok(existsSync(join(ROOT, file)), `scripts/test-rls.sh runs a missing file: ${file}`);
    assert.ok(isTriggered(file, triggers), `the pre-push hook would skip a change to ${file}`);
  }
});

test("every script scripts/test-rls.sh calls triggers the hook", () => {
  const code = SCRIPT.split("\n")
    .map((line) => line.replace(/^\s*#.*$/, ""))
    .join("\n");
  for (const [script] of code.matchAll(/\bscripts\/[\w./-]+\.(?:sh|bash|py|[cm]?[jt]sx?)\b/g)) {
    if (script === "scripts/mcp-pack-smoke.sh") continue; // opt-in (MCP_PACK_SMOKE=1), not an RLS suite
    assert.ok(isTriggered(script, triggers), `the pre-push hook would skip a change to ${script}`);
  }
});

test("each lock-source pattern still matches a tracked file", () => {
  for (const pattern of SOURCE_TRIGGERS) {
    assert.ok(
      tracked.some((path) => pattern.test(path)),
      `${pattern} matches no file`,
    );
  }
});

test("the hook asks the derivation, not a hand-kept list", () => {
  const hook = readFileSync(join(ROOT, ".husky/pre-push"), "utf8");
  assert.match(hook, /node scripts\/ci\/rls-trigger-paths\.mjs --match/);
  assert.doesNotMatch(hook, /grep -qE/);
});

test("reads plain vitest arguments relative to their package", () => {
  const dirs = new Map([["@playa-os/db", "packages/db"]]);
  const script = "pnpm --filter @playa-os/db exec vitest run \\\n  src/a.integration.test.ts \\\n  --maxWorkers=2\n";
  assert.deepEqual(suiteFiles(script, dirs), ["packages/db/src/a.integration.test.ts"]);
});

test("refuses vitest arguments it cannot split exactly", () => {
  const dirs = new Map();
  for (const args of ["'src/a b.test.ts'", '"src/a.test.ts"', "src/a\\ b.test.ts", "$SUITES", "src/*.test.ts"]) {
    assert.throws(() => suiteFiles(`pnpm exec vitest run ${args}\n`, dirs), /cannot read/, args);
  }
});
