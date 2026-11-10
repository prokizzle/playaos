// The pre-push hook decides whether a push runs the runtime RLS suites (scripts/test-rls.sh).
// These tests run the real .husky/pre-push in a scratch repository with the runner stubbed out,
// so each case asserts only whether the suites would run (playa-0i3qp.11.15).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const HOOK = resolve(dirname(fileURLToPath(import.meta.url)), "../../.husky/pre-push");
const DERIVE = resolve(dirname(fileURLToPath(import.meta.url)), "rls-trigger-paths.mjs");
const ZERO = "0".repeat(40);
const scratch = [];
// The stub runner records whether it ran under bash proper (not dash, not bash in POSIX mode as
// /bin/sh): scripts/test-rls.sh relies on bash's `set -o pipefail` and arrays.
const STUB = 'if [ -n "$BASH_VERSION" ] && ! shopt -oq posix; then echo bash; else echo sh; fi > .rls-ran';
// Hermetic git: no global or system config, so a developer's hooks or settings cannot change a case.
const GIT_ENV = (() => {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@t",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@t",
  };
  delete env.SKIP_RLS_TESTS;
  return env;
})();

after(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
});

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "pre-push-rls-"));
  scratch.push(dir);
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: GIT_ENV }).trim();
  git("init", "-q", "-b", "main");
  const commit = (path, body = path) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), `${body}\n`);
    git("add", "-A");
    git("commit", "-q", "-m", path);
    return git("rev-parse", "HEAD");
  };
  // The stub runner records that the suites ran; it is the base commit, so it is not a change. Its
  // second line is never run, but the hook's derivation reads it as one suite in packages/x.
  commit("scripts/test-rls.sh", `${STUB}\nexit 0\npnpm --filter @t/x exec vitest run src/a/lock.integration.test.ts`);
  commit("packages/x/package.json", JSON.stringify({ name: "@t/x" }));
  commit("scripts/ci/rls-trigger-paths.mjs", readFileSync(DERIVE, "utf8"));
  commit("README.md");
  return { dir, git, commit };
}

/** Runs the hook with one stdin line per ref and reports whether it ran the suites. */
function push({ dir }, lines, env = {}) {
  rmSync(join(dir, ".rls-ran"), { force: true });
  const input = `${lines.map((l) => `refs/heads/b ${l.local} refs/heads/b ${l.remote}`).join("\n")}\n`;
  const result = spawnSync("sh", [HOOK], { cwd: dir, input, encoding: "utf8", env: { ...GIT_ENV, ...env } });
  assert.equal(
    result.status,
    0,
    `hook exited ${result.status} (signal ${result.signal})\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  const marker = join(dir, ".rls-ran");
  const ran = existsSync(marker);
  return { ran, shell: ran ? readFileSync(marker, "utf8").trim() : null, stdout: result.stdout };
}

function setOriginMain(r) {
  r.git("update-ref", "refs/remotes/origin/main", r.git("rev-parse", "main"));
}

test("a fast-forward push runs the suites when it touches packages/db", () => {
  const r = repo();
  setOriginMain(r);
  r.git("checkout", "-q", "-b", "b");
  const remote = r.commit("docs/a.md");
  const local = r.commit("packages/db/src/q.ts");
  assert.equal(push(r, [{ local, remote }]).ran, true);
});

test("runs the suites under bash, whatever /bin/sh is", () => {
  const r = repo();
  setOriginMain(r);
  r.git("checkout", "-q", "-b", "b");
  const remote = r.git("rev-parse", "HEAD");
  const local = r.commit("packages/db/src/q.ts");
  assert.equal(push(r, [{ local, remote }]).shell, "bash");

  // The no-base path runs the suites too, and must use bash as well.
  const s = repo();
  s.git("checkout", "-q", "-b", "b");
  const tip = s.commit("docs/a.md");
  assert.equal(push(s, [{ local: tip, remote: ZERO }]).shell, "bash");
});

test("a fast-forward push of unrelated files skips the suites", () => {
  const r = repo();
  setOriginMain(r);
  r.git("checkout", "-q", "-b", "b");
  const remote = r.commit("packages/db/src/q.ts");
  const local = r.commit("docs/a.md");
  assert.equal(push(r, [{ local, remote }]).ran, false);
});

test("a push that changes scripts/test-rls.sh runs the suites", () => {
  const r = repo();
  setOriginMain(r);
  r.git("checkout", "-q", "-b", "b");
  const remote = r.git("rev-parse", "HEAD");
  const local = r.commit("scripts/test-rls.sh", `${STUB} # new suite`);
  assert.equal(push(r, [{ local, remote }]).ran, true);
});

test("a push that changes a suite file test-rls.sh runs triggers the suites (playa-0i3qp.11.36)", () => {
  const r = repo();
  setOriginMain(r);
  r.git("checkout", "-q", "-b", "b");
  const remote = r.git("rev-parse", "HEAD");
  const local = r.commit("packages/x/src/a/lock.integration.test.ts");
  assert.equal(push(r, [{ local, remote }]).ran, true);
});

test("portal-data lock and writability source triggers the suites; other portal-data does not", () => {
  for (const [path, ran] of [
    ["packages/portal-data/src/participation/org-lock.ts", true],
    ["packages/portal-data/src/org/event-writable.ts", true],
    ["apps/portal/src/lib/row-event-writable.ts", true],
    ["packages/portal-data/src/participation/write.ts", false],
    ["packages/x/src/a/other.ts", false],
  ]) {
    const r = repo();
    setOriginMain(r);
    r.git("checkout", "-q", "-b", "b");
    const remote = r.git("rev-parse", "HEAD");
    const local = r.commit(path);
    assert.equal(push(r, [{ local, remote }]).ran, ran, path);
  }
});

test("runs the suites, loudly, when the trigger derivation fails", () => {
  const r = repo();
  setOriginMain(r);
  r.git("checkout", "-q", "-b", "b");
  const remote = r.git("rev-parse", "HEAD");
  // A derivation that throws must not read as "nothing triggered".
  const local = r.commit("scripts/ci/rls-trigger-paths.mjs", "throw new Error('broken');");
  const { ran, stdout } = push(r, [{ local, remote }]);
  assert.equal(ran, true);
  assert.match(stdout, /cannot derive the RLS trigger paths/);
});

test("stderr from a derivation that succeeds is not read as a trigger", () => {
  const r = repo();
  setOriginMain(r);
  r.git("checkout", "-q", "-b", "b");
  const remote = r.git("rev-parse", "HEAD");
  const local = r.commit("docs/a.md");
  // Node writes warnings to stderr; preload one so the derivation prints noise and no hits.
  const preload = join(r.dir, "noise.mjs"); // untracked, so not part of the push
  writeFileSync(preload, 'console.error("(node) warning: noise");\n');
  const noisy = { NODE_OPTIONS: `--import=${preload}` };
  const { ran, stdout } = push(r, [{ local, remote }], noisy);
  assert.equal(ran, false, stdout);
  assert.doesNotMatch(stdout, /noise/);
});

test("a force-push after a rebase runs the suites for the branch's own db commits", () => {
  const r = repo();
  r.git("checkout", "-q", "-b", "b");
  const remote = r.commit("packages/db/src/q.ts");
  // main moves on with unrelated files, and the branch is rebased onto it.
  r.git("checkout", "-q", "main");
  r.commit("docs/main.md");
  setOriginMain(r);
  r.git("checkout", "-q", "b");
  r.git("rebase", "-q", "--no-autostash", "main");
  const local = r.git("rev-parse", "HEAD");
  // remote..local holds only main's docs commit; the branch's db commit must still count.
  assert.equal(r.git("diff", "--name-only", `${remote}..${local}`), "docs/main.md");
  assert.equal(push(r, [{ local, remote }]).ran, true);
});

test("a force-push after a rebase of unrelated files skips the suites", () => {
  const r = repo();
  r.git("checkout", "-q", "-b", "b");
  const remote = r.commit("docs/a.md");
  r.git("checkout", "-q", "main");
  r.commit("packages/db/src/main.ts");
  setOriginMain(r);
  r.git("checkout", "-q", "b");
  r.git("rebase", "-q", "--no-autostash", "main");
  const local = r.git("rev-parse", "HEAD");
  assert.equal(push(r, [{ local, remote }]).ran, false);
});

test("a new branch compares against main", () => {
  const r = repo();
  setOriginMain(r);
  r.git("checkout", "-q", "-b", "b");
  const db = r.commit("packages/db/src/q.ts");
  assert.equal(push(r, [{ local: db, remote: ZERO }]).ran, true);

  r.git("checkout", "-q", "-b", "c", "main");
  const docs = r.commit("docs/a.md");
  assert.equal(push(r, [{ local: docs, remote: ZERO }]).ran, false);
});

test("runs the suites, loudly, when it cannot find a base", () => {
  const r = repo();
  // No origin/main in this clone: the hook cannot tell what a new branch changes.
  r.git("checkout", "-q", "-b", "b");
  const local = r.commit("docs/a.md");
  const { ran, stdout } = push(r, [{ local, remote: ZERO }]);
  assert.equal(ran, true);
  assert.match(stdout, /cannot tell what this push changes/);
});

test("a branch deletion runs nothing", () => {
  const r = repo();
  setOriginMain(r);
  assert.equal(push(r, [{ local: ZERO, remote: r.git("rev-parse", "HEAD") }]).ran, false);
});

test("copies of the hook stay executable as shell", () => {
  // Guards the scratch setup itself: the hook must parse as POSIX sh.
  const dir = mkdtempSync(join(tmpdir(), "pre-push-rls-"));
  scratch.push(dir);
  copyFileSync(HOOK, join(dir, "pre-push"));
  assert.equal(spawnSync("sh", ["-n", join(dir, "pre-push")]).status, 0);
});
