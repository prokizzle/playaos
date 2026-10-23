#!/usr/bin/env node

/**
 * Writes or updates .env.local with Supabase local dev values from `supabase status -o json`.
 * Run from repo root: node scripts/setup-env-local-supabase.mjs
 * Requires: supabase start (Supabase running locally).
 */

import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const ENV_PATH = join(ROOT, ".env.local");

const SUPABASE_KEYS = [
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_JWT_SECRET",
  "NEXT_PUBLIC_APP_URL",
];

function run(cmd) {
  try {
    return execSync(cmd, { encoding: "utf8", cwd: ROOT });
  } catch {
    return null;
  }
}

let status;
try {
  status = JSON.parse(run("supabase status -o json") || "{}");
} catch {
  process.stderr.write("Run 'supabase start' first, then run this script again.\n");
  process.exit(1);
}

const API_URL = status.API_URL || "http://127.0.0.1:54321";
const ANON_KEY = status.ANON_KEY || "";
const SERVICE_ROLE_KEY = status.SERVICE_ROLE_KEY || "";
const JWT_SECRET = status.JWT_SECRET || "super-secret-jwt-token-with-at-least-32-characters-long";

if (!ANON_KEY || !SERVICE_ROLE_KEY) {
  process.stderr.write("Could not read ANON_KEY or SERVICE_ROLE_KEY from supabase status.\n");
  process.exit(1);
}

const newVars = {
  SUPABASE_URL: API_URL,
  NEXT_PUBLIC_SUPABASE_URL: API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ANON_KEY,
  SUPABASE_SECRET_KEY: SERVICE_ROLE_KEY,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
  SUPABASE_JWT_SECRET: JWT_SECRET,
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
};

const lines = [];
if (existsSync(ENV_PATH)) {
  const content = readFileSync(ENV_PATH, "utf8");
  const seen = new Set(SUPABASE_KEYS);
  for (const line of content.split("\n")) {
    const key = line.split("=")[0]?.trim();
    if (key && seen.has(key)) continue;
    lines.push(line);
  }
  // trim trailing empty lines
  while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
}

const block = [
  "",
  "# Supabase local (set by scripts/setup-env-local-supabase.mjs)",
  ...Object.entries(newVars).map(([k, v]) => `${k}=${v}`),
  "",
].join("\n");

writeFileSync(ENV_PATH, lines.join("\n") + block, "utf8");
process.stdout.write("Updated .env.local with Supabase local vars (Vercel integration names).\n");
process.stdout.write(`  SUPABASE_URL=${API_URL}\n`);
process.stdout.write("  NEXT_PUBLIC_APP_URL=http://localhost:3000\n");
process.stdout.write("Add other secrets (e.g. NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN) as needed.\n");
