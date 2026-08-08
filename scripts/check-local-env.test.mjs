/**
 * Proves the `.env.local` guard actually fires (PLA-1053).
 *
 * Written against fixtures rather than the developer's own file, because a check that only ever
 * runs against one machine's config cannot be shown to detect anything — it passes for whoever
 * wrote it and that is the end of the evidence. Each case below asserts on the *specific* finding,
 * not merely on a non-zero exit: an assertion of "it errored" would pass for a script that crashed
 * on startup, which is the vacuous-guard trap this file exists to avoid.
 */

import { afterAll, describe, expect, it } from "vitest";

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "playaos-env-check-"));

/**
 * Both refs are fictional and resolution is stubbed via PLAYAOS_ENV_CHECK_FAKE_DNS, so the suite
 * makes no network call. An earlier version pointed LIVE_REF at the real `exampleprojectrefaaa`,
 * which made these tests fail on a restricted network and set them up to fail for the wrong reason
 * the day that project is renamed or deleted.
 */
const LIVE_REF = "aaaalivesupabase0000";
const DEAD_REF = "zzzznotaproject00000";

const DEFAULT_DNS = `${LIVE_REF}=ok,${DEAD_REF}=ENOTFOUND`;

function run(contents, { dns = DEFAULT_DNS, args = [] } = {}) {
  const path = join(dir, `env-${Math.random().toString(36).slice(2)}`);
  writeFileSync(path, contents);
  const res = spawnSync("node", ["scripts/check-local-env.mjs", "--file", path, ...args], {
    encoding: "utf8",
    env: { ...process.env, PLAYAOS_ENV_CHECK_FAKE_DNS: dns },
  });
  return { status: res.status, out: `${res.stdout}${res.stderr}` };
}

const RLS_URL = "DATABASE_URL_RLS=postgresql://rls_client:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres";

const healthy = [
  `NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`,
  `DATABASE_URL=postgresql://postgres.${LIVE_REF}:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
  RLS_URL,
].join("\n");

afterAll(() => {
  // fs.rmSync rather than shelling out to `rm -rf` — no external binary, no POSIX assumption.
  rmSync(dir, { recursive: true, force: true });
});

describe("check-local-env", () => {
  it("passes a consistent file", () => {
    const { status, out } = run(healthy);
    // The load-bearing assertion of the whole file. If the happy path fails, every "it detects X"
    // case below could be passing for reasons unrelated to X.
    expect(out).not.toMatch(/✗/);
    expect(status).toBe(0);
  });

  it("exits 0 when the file is absent rather than inventing a finding", () => {
    const res = spawnSync("node", ["scripts/check-local-env.mjs", "--file", join(dir, "does-not-exist")], {
      encoding: "utf8",
    });
    // Absence means the contributor supplies config another way. Failing here would fire the guard
    // at people it has nothing to say to.
    expect(res.status).toBe(0);
    expect(`${res.stdout}${res.stderr}`).toMatch(/not present/i);
  });

  it("refuses to run when the DNS stub does not cover a ref", () => {
    const { status, out } = run(`NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`, {
      dns: `${DEAD_REF}=ENOTFOUND`,
    });
    // Neither silent fallback to real DNS (which would un-hermetic the suite) nor a default of
    // ENOTFOUND (which would invent a deletion). Exit 2 = the harness is wrong, not the file.
    expect(status).toBe(2);
    expect(out).toMatch(/declares no verdict for "aaaalivesupabase0000"/);
  });

  it("rejects --file followed by another flag instead of a path", () => {
    const res = spawnSync("node", ["scripts/check-local-env.mjs", "--file", "--quiet"], { encoding: "utf8" });
    // Without this, "--quiet" is read as the filename, the read fails as ENOENT, and the script
    // reports "not present" and exits 0 — a typo silently turning the guard off.
    expect(res.status).toBe(2);
    expect(`${res.stdout}${res.stderr}`).toMatch(/--file requires a path/);
  });

  it("extracts the project ref from a direct-connection host", () => {
    // postgresql://postgres:pw@db.<ref>.supabase.co — the username carries no ref, so the host is
    // the only place it appears. Missing this made the db-vs-api check silently skip.
    const { status, out } = run(
      [
        `NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`,
        `DATABASE_URL=postgresql://postgres:pw@db.${DEAD_REF}.supabase.co:5432/postgres`,
      ].join("\n"),
    );
    expect(out).toMatch(/database connection points at project/);
    expect(status).toBe(1);
  });

  it("extracts the project ref from a pooler URL whose role is not postgres", () => {
    // DATABASE_URL_RLS connects as `rls_client`, not `postgres`. While the pooler pattern was
    // pinned to the `postgres.` username, that variable produced a null ref — so it was excluded
    // from both the multi-ref comparison and DNS resolution, which is most of what this guard is.
    const { status, out } = run(
      [
        `NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`,
        `DATABASE_URL=postgresql://postgres.${LIVE_REF}:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
        `DATABASE_URL_RLS=postgresql://rls_client.${DEAD_REF}:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
      ].join("\n"),
    );
    expect(out).toMatch(/Multiple Supabase project refs/);
    expect(out).toMatch(/DATABASE_URL_RLS/);
    expect(status).toBe(1);
  });

  it("does not treat a dotted username as a project ref", () => {
    // The `{20}` on the ref is the only thing separating `<role>.<ref>` from an ordinary username
    // that happens to contain a dot. Without it this fixture would report a fictional second ref.
    const { status, out } = run(
      [
        `NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`,
        `DATABASE_URL=postgresql://postgres.${LIVE_REF}:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
        "DATABASE_URL_RLS=postgresql://first.last:pw@localhost:5432/playaos",
      ].join("\n"),
    );
    expect(out).not.toMatch(/Multiple Supabase project refs/);
    expect(status).toBe(0);
  });

  it("does not call a transient resolver failure a deleted project", () => {
    const { status, out } = run(`NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co\n${healthy}`, {
      dns: `${LIVE_REF}=EAI_AGAIN`,
    });
    // EAI_AGAIN is a retry, not a deletion. Telling someone their live project is gone because
    // their resolver hiccuped is a worse diagnosis than the `fetch failed` this replaces.
    expect(out).toMatch(/transient DNS or local network problem/);
    expect(out).not.toMatch(/almost certainly deleted/);
    expect(status).toBe(0);
  });

  it("detects a project ref whose hostname does not resolve", () => {
    const { status, out } = run(`NEXT_PUBLIC_SUPABASE_URL=https://${DEAD_REF}.supabase.co`);
    expect(out).toMatch(new RegExp(`${DEAD_REF}[\\s\\S]*does not resolve`));
    expect(status).toBe(1);
  });

  it("names the variables affected by a dead ref", () => {
    const { out } = run(
      [`NEXT_PUBLIC_SUPABASE_URL=https://${DEAD_REF}.supabase.co`, `SUPABASE_URL=https://${DEAD_REF}.supabase.co`].join(
        "\n",
      ),
    );
    // Naming them is the entire value over `fetch failed` — assert the list, not just the verdict.
    expect(out).toMatch(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(out).toMatch(/SUPABASE_URL/);
  });

  it("detects two different project refs among the API variables alone", () => {
    // Deliberately sets no DATABASE_URL/POSTGRES_URL, so the separate db-vs-api comparison cannot
    // fire and only the multi-ref check can produce this finding. An earlier version of this test
    // asserted /Multiple Supabase project refs|points at project/ against a fixture where BOTH
    // checks fired — so the multi-ref check could be deleted outright and the test still passed.
    // Verified by mutation: disabling `refs.length > 1` now fails this case.
    const { out } = run(
      [`NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`, `SUPABASE_URL=https://${DEAD_REF}.supabase.co`].join(
        "\n",
      ),
    );
    expect(out).toMatch(/Multiple Supabase project refs/);
    expect(out).toMatch(new RegExp(`${LIVE_REF}[\\s\\S]*${DEAD_REF}|${DEAD_REF}[\\s\\S]*${LIVE_REF}`));
  });

  it("detects the database and API pointing at different projects", () => {
    const { status, out } = run(
      [
        `NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`,
        `DATABASE_URL=postgresql://postgres.${DEAD_REF}:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
      ].join("\n"),
    );
    // The dangerous split: queries and Auth/Storage calls landing in different projects.
    expect(out).toMatch(/database connection points at project/);
    expect(status).toBe(1);
  });

  it("detects a missing database connection entirely", () => {
    const { status, out } = run(`NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`);
    expect(out).toMatch(/Neither DATABASE_URL nor POSTGRES_URL/);
    expect(status).toBe(1);
  });

  it("detects a missing RLS connection string", () => {
    const { status, out } = run(
      [
        `NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`,
        `DATABASE_URL=postgresql://postgres.${LIVE_REF}:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
      ].join("\n"),
    );
    // dbRls is lazy and has no fallback, so this one is invisible until an authenticated query runs.
    expect(out).toMatch(/DATABASE_URL_RLS is not set/);
    expect(status).toBe(1);
  });

  it("flags the implicit POSTGRES_URL fallback without blocking on it", () => {
    const { status, out } = run(
      [
        `NEXT_PUBLIC_SUPABASE_URL=https://${LIVE_REF}.supabase.co`,
        `POSTGRES_URL=postgresql://postgres.${LIVE_REF}:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
        RLS_URL,
      ].join("\n"),
    );
    expect(out).toMatch(/falling back to POSTGRES_URL/);
    // A note, not a problem: it works, it is merely implicit. Exit 0 keeps the guard from crying
    // wolf on a working configuration.
    expect(status).toBe(0);
  });

  it.each([
    ["Clerk", "CLERK_SECRET_KEY=sk_test_x"],
    ["Clerk", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_x"],
    ["Neon", "NEON_DATABASE_URL=postgresql://u:p@ep-x.neon.tech/db"],
    ["Sanity", "SANITY_API_READ_TOKEN=sk-x"],
  ])("flags leftover %s credentials", (name, line) => {
    const { out } = run(`${healthy}\n${line}`);
    expect(out).toMatch(new RegExp(`${name} variable`));
  });

  it("ignores removed-stack keys that are present but empty", () => {
    const { status, out } = run(`${healthy}\nCLERK_SECRET_KEY=\nNEON_PGHOST=`);
    // An empty key is a leftover line, not a leaked credential. Flagging it would train people to
    // ignore the guard.
    expect(out).not.toMatch(/Clerk variable/);
    expect(status).toBe(0);
  });

  it("groups a stack's prefixes into one finding", () => {
    const { out } = run(`${healthy}\nCLERK_SECRET_KEY=sk_test_x\nNEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_x`);
    // CLERK_ and NEXT_PUBLIC_CLERK_ are one problem. Reporting twice made a single issue read as two.
    expect(out.match(/Clerk variable/g) ?? []).toHaveLength(1);
    expect(out).toMatch(/2 Clerk variable/);
  });

  it("ignores comments and blank lines", () => {
    const { status, out } = run(`# CLERK_SECRET_KEY=sk_live_real\n\n${healthy}\n`);
    expect(out).not.toMatch(/Clerk variable/);
    expect(status).toBe(0);
  });

  it("strips surrounding quotes from values", () => {
    const { status } = run(
      [
        `NEXT_PUBLIC_SUPABASE_URL="https://${LIVE_REF}.supabase.co"`,
        `DATABASE_URL='postgresql://postgres.${LIVE_REF}:pw@aws-1-us-east-1.pooler.supabase.com:5432/postgres'`,
        RLS_URL,
      ].join("\n"),
    );
    // A quoted URL that fails ref extraction would silently skip every Supabase check.
    expect(status).toBe(0);
  });
});
