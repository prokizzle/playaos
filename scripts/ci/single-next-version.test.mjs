// One `next` in the lockfile. Workspace packages that only peer-depend on next resolve that peer
// on their own, so a grouped bump of the apps left packages/ui on the previous release. Two copies
// split `next/image`: an app test's vi.mock("next/image") then missed the copy @playaos/ui-kit
// imports, and the brc directory avatar test failed on #2535 and #2537. Each peer-only package
// therefore pins next as a devDependency, which Dependabot's next group bumps with the apps.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");

test("pnpm-lock.yaml resolves exactly one next version", () => {
  const lock = readFileSync(resolve(root, "pnpm-lock.yaml"), "utf8");
  const versions = new Set([...lock.matchAll(/^ {2}next@(\d+\.\d+\.\d+[^:(\s]*)/gm)].map((match) => match[1]));
  assert.equal(versions.size, 1, `expected one next version, found: ${[...versions].join(", ")}`);
});
