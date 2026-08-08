#!/usr/bin/env node
import { lookup } from "node:dns/promises";
/**
 * Fails loudly when `.env.local` has rotted (PLA-1053).
 *
 * The failure this exists to catch is silent by nature. When a Supabase project is deleted, its
 * hostname stops resolving and `supabase-js` surfaces a bare `fetch failed` with no mention of
 * which host, which project, or which variable — so the natural reading is "the network is being
 * flaky", not "this config points at something that no longer exists". The queue-infra outage ran
 * four months on exactly that misreading, and `.env.local` was found pointing at a deleted project
 * again in August 2026, six variables deep, with the live project ref appearing nowhere in the file.
 *
 * Runs on `predev`. Deliberately hard-fails rather than warning: a dev server booted against a dead
 * backend looks like it is working right up until the first query, which is the whole problem. A
 * guard that quietly no-ops reads as coverage and is worse than none (see `.husky/pre-push`, which
 * takes the same position on Docker being unavailable).
 *
 *   node scripts/check-local-env.mjs            # used by predev
 *   node scripts/check-local-env.mjs --quiet    # findings only, no OK lines
 */
import { readFileSync } from "node:fs";

/**
 * Defaults to `.env.local`; `--file` exists so the checks can be exercised against fixtures. A
 * guard whose only input is the developer's own machine cannot be proven to fire.
 */
const fileFlag = process.argv.indexOf("--file");
const fileArg = fileFlag !== -1 ? process.argv[fileFlag + 1] : null;
const QUIET = process.argv.includes("--quiet");

// `--file --quiet` must not be read as "the file is named --quiet". That path ends at a missing
// file, which this script treats as "nothing to validate" and exits 0 — so a typo would turn the
// guard off silently, which is precisely the failure it exists to catch.
if (fileFlag !== -1 && (!fileArg || fileArg.startsWith("--"))) {
  process.stderr.write(`--file requires a path${fileArg ? ` (got "${fileArg}")` : ""}\n`);
  process.exit(2);
}

const ENV_PATH = fileArg ?? ".env.local";

/**
 * Integrations removed from runtime. A live credential for a system this codebase no longer talks
 * to cannot be used for anything legitimate, and still leaks if the file does.
 */
const REMOVED_STACKS = [
  {
    name: "Clerk",
    prefixes: ["CLERK_", "NEXT_PUBLIC_CLERK_"],
    removedIn: "PLA-926 — runtime auth is Supabase Auth",
  },
  {
    name: "Neon",
    prefixes: ["NEON_"],
    removedIn: "migrated to Supabase on 2026-03-28",
  },
  {
    name: "Sanity",
    prefixes: ["SANITY_", "NEXT_PUBLIC_SANITY_"],
    removedIn: "no third-party CMS, and none planned",
  },
];

const problems = [];
const notes = [];

function parseEnv(text) {
  const vars = new Map();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    vars.set(key, value);
  }
  return vars;
}

/** Supabase encodes the project ref in both the API hostname and the pooler username. */
function projectRef(value) {
  if (!value) return null;
  // API URL: https://<ref>.supabase.co
  const api = value.match(/https?:\/\/([a-z0-9]{20})\.supabase\.co/);
  if (api) return api[1];
  // Pooler: postgresql://<role>.<ref>@aws-N-region.pooler.supabase.com
  //
  // The role is not always `postgres`. DATABASE_URL_RLS connects as `rls_client` (ADR-013), so
  // hardcoding the username left that variable with a null ref — excluded from the multi-ref
  // comparison and from DNS resolution, which is most of what this guard does. The `{20}` on the
  // ref is what keeps a username that merely contains a dot from matching.
  const pooler = value.match(/postgres(?:ql)?:\/\/[a-z0-9_]+\.([a-z0-9]{20})[:@]/);
  if (pooler) return pooler[1];
  // Direct connection: postgresql://postgres:pw@db.<ref>.supabase.co:5432/postgres — the username
  // carries no ref here, so the host is the only place it appears. Missing this meant a direct
  // connection yielded a null ref and silently skipped the db-vs-api mismatch check.
  const direct = value.match(/@db\.([a-z0-9]{20})\.supabase\.co/);
  if (direct) return direct[1];
  return null;
}

function isLocalTarget(value) {
  return /localhost|127\.0\.0\.1|host\.docker\.internal|\.local\b/.test(value ?? "");
}

let text;
try {
  text = readFileSync(ENV_PATH, "utf8");
} catch (err) {
  if (err.code === "ENOENT") {
    // Absence is not rot. A contributor may be supplying config another way (exported shell env,
    // direnv, a Docker stack). Validating a file that was never claimed to exist would make this
    // guard fire on people it has nothing to say to.
    if (!QUIET) process.stdout.write(`${ENV_PATH} not present — nothing to validate.\n`);
    process.exit(0);
  }
  throw err;
}

const vars = parseEnv(text);

// ── 1. Dead project refs ────────────────────────────────────────────────────
// The headline failure. Every Supabase-shaped value carries the project ref, so a mismatch between
// them — or a ref whose hostname no longer resolves — is detectable before any client is built.
const refSources = new Map();
for (const [key, value] of vars) {
  const ref = projectRef(value);
  if (ref) {
    if (!refSources.has(ref)) refSources.set(ref, []);
    refSources.get(ref).push(key);
  }
}

const refs = [...refSources.keys()];
if (refs.length > 1) {
  const detail = refs.map((r) => `${r} (${refSources.get(r).join(", ")})`).join(" vs ");
  problems.push(
    `Multiple Supabase project refs in ${ENV_PATH}: ${detail}.\n` +
      "    Every Supabase variable must name the same project, or reads and writes land in different places.",
  );
}

/**
 * Resolves a project's hostname, with a fixture override so the test suite does not depend on the
 * live internet. Without it these tests assert against a real Supabase project — they would fail
 * on a restricted network, and would start failing for the wrong reason the day that project is
 * renamed or deleted. A guard whose own tests rot is not much of a guard.
 *
 * Format: PLAYAOS_ENV_CHECK_FAKE_DNS="ref1=ok,ref2=ENOTFOUND,ref3=EAI_AGAIN"
 */
const fakeDns = new Map(
  (process.env.PLAYAOS_ENV_CHECK_FAKE_DNS ?? "")
    .split(",")
    .filter(Boolean)
    .map((pair) => {
      const [ref, verdict] = pair.split("=");
      return [ref?.trim(), (verdict ?? "ok").trim()];
    }),
);

async function resolveRef(ref) {
  if (fakeDns.size > 0) {
    const verdict = fakeDns.get(ref);
    // An unlisted ref is a stub that does not cover its input. Falling back to a real lookup here
    // would silently make the suite non-hermetic again — the exact problem this mode exists to fix
    // — and defaulting it to ENOTFOUND would report a fictional deletion. Refuse instead, so the
    // gap is impossible to miss and impossible to mistake for a finding about the file.
    if (verdict === undefined) {
      process.stderr.write(
        `PLAYAOS_ENV_CHECK_FAKE_DNS is set but declares no verdict for "${ref}".\n` +
          "Add it as ref=ok|ENOTFOUND|EAI_AGAIN, or unset the variable to use real DNS.\n",
      );
      process.exit(2);
    }
    if (verdict === "ok") return { ok: true };
    return { ok: false, code: verdict };
  }
  try {
    await lookup(`${ref}.supabase.co`);
    return { ok: true };
  } catch (err) {
    return { ok: false, code: err?.code ?? "UNKNOWN" };
  }
}

await Promise.all(
  refs.map(async (ref) => {
    const host = `${ref}.supabase.co`;
    const result = await resolveRef(ref);
    if (result.ok) return;

    const affected = refSources.get(ref).join(", ");
    // ENOTFOUND means the name genuinely does not exist — that is deletion. EAI_AGAIN and friends
    // are transient or a local resolver problem, and reporting those as "deleted" would send
    // someone rebuilding a project that is perfectly alive.
    //
    // Only ENOTFOUND: dns.lookup() surfaces a nonexistent name as ENOTFOUND and never as NXDOMAIN
    // (verified against node:dns/promises). An `|| result.code === "NXDOMAIN"` here was dead code.
    if (result.code === "ENOTFOUND") {
      problems.push(
        `Supabase project "${ref}" does not resolve in DNS (${host}, ${result.code}).\n` +
          `    The project was almost certainly deleted. Variables affected: ${affected}.\n` +
          "    This is the failure that surfaces as a bare `fetch failed` with no host named.",
      );
    } else {
      notes.push(
        `Could not resolve "${host}" (${result.code}).\n` +
          "    This looks like a transient DNS or local network problem rather than a deleted\n" +
          `    project — re-run before changing anything. Variables affected: ${affected}.`,
      );
    }
  }),
);

// ── 2. Database connection ──────────────────────────────────────────────────
// packages/db/src/client.ts reads DATABASE_URL and falls back to POSTGRES_URL. A fallback pointing
// somewhere different from the primary is worse than a missing primary, because it succeeds.
const dbUrl = vars.get("DATABASE_URL");
const pgUrl = vars.get("POSTGRES_URL");
if (!dbUrl && !pgUrl) {
  problems.push(
    "Neither DATABASE_URL nor POSTGRES_URL is set.\n" +
      "    packages/db/src/client.ts throws on both being absent — every DB-touching command fails.",
  );
} else if (!dbUrl && pgUrl) {
  notes.push(
    "DATABASE_URL is unset; packages/db/src/client.ts is falling back to POSTGRES_URL.\n" +
      "    Set DATABASE_URL explicitly so the connection target is not implicit.",
  );
}

// dbRls is lazy — it has no fallback and throws only when the first authenticated query runs, so a
// missing value here is invisible at boot and surfaces as a crash mid-session. Exactly the class of
// rot this guard exists to catch.
if (!vars.get("DATABASE_URL_RLS")) {
  problems.push(
    "DATABASE_URL_RLS is not set.\n" +
      "    packages/db/src/client.ts throws on the first dbRls query — every RLS-enforced read fails.",
  );
}

const dbRef = projectRef(dbUrl ?? pgUrl ?? "");
const apiRef = projectRef(vars.get("NEXT_PUBLIC_SUPABASE_URL") ?? "");
if (dbRef && apiRef && dbRef !== apiRef) {
  problems.push(
    `The database connection points at project "${dbRef}" while NEXT_PUBLIC_SUPABASE_URL points at "${apiRef}".\n` +
      "    Queries and Auth/Storage calls would hit different projects.",
  );
}

// ── 3. Credentials for removed integrations ─────────────────────────────────
for (const stack of REMOVED_STACKS) {
  // Grouped by stack, not by prefix — Clerk and Sanity each own two prefixes, and reporting them
  // separately made one problem read as two.
  const found = [...vars.keys()].filter(
    (k) => stack.prefixes.some((p) => k.startsWith(p)) && (vars.get(k) ?? "") !== "",
  );
  if (found.length > 0) {
    notes.push(
      `${found.length} ${stack.name} variable(s) still set: ${found.slice(0, 4).join(", ")}${found.length > 4 ? ", …" : ""}\n` +
        `    ${stack.name} was removed (${stack.removedIn}). Remove these — they are unusable and still leak.`,
    );
  }
}

// ── 4. Report ───────────────────────────────────────────────────────────────
const out = problems.length > 0 ? process.stderr : process.stdout;

if (problems.length === 0 && notes.length === 0) {
  if (!QUIET) {
    const target = refs[0]
      ? `project ${refs[0]}`
      : isLocalTarget(dbUrl ?? pgUrl)
        ? "a local database"
        : "configured targets";
    process.stdout.write(`${ENV_PATH} looks consistent (${target}).\n`);
  }
  process.exit(0);
}

out.write(`\n${ENV_PATH} check\n${"─".repeat(60)}\n`);
for (const p of problems) out.write(`  ✗ ${p}\n`);
for (const n of notes) out.write(`  ! ${n}\n`);

if (problems.length > 0) {
  out.write(
    `${"─".repeat(60)}\n` +
      "Fix before running the dev server — it would start and appear healthy until the first query.\n" +
      "Correct values: Supabase dashboard → project playa-os → Connect (URI) and Settings → API keys.\n" +
      "Prefer the session pooler on 5432 over transaction mode on 6543 for anything running\n" +
      "multi-statement transactions. See PLA-1053.\n\n",
  );
  process.exit(1);
}

out.write(`${"─".repeat(60)}\nNo blocking problems. See PLA-1053.\n\n`);
process.exit(0);
