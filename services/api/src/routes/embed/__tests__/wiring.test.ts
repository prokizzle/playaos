/**
 * Wiring guard for the embed surface (PLA-1199).
 *
 * `/api/v1` has had `routes/v1/__tests__/wiring.test.ts` since PLA-1195; the
 * embed surface had no equivalent, and three separate drifts shipped unnoticed:
 *
 *   1. `embedAdminGivebutter` was declared but never mounted in `index.ts`, so
 *      all four of its handlers 404'd through `client.admin.givebutter.*`.
 *   2. `client.admin.applications.history()` targeted `/admin/applications/:id/history`,
 *      which no mounted router defines.
 *   3. `client.members.shifts.signup()` sent `PUT /shifts/signup` at a route
 *      registered only for `POST` — member shift signup was broken end to end.
 *
 * Defect 3 is why this compares **verbs**, not just paths: a path-only check
 * matches `/shifts/signup` on both sides and sees nothing wrong.
 *
 * Like the v1 guard this is a static-source check rather than a request-driven
 * test. Booting Hono and asserting per-route wouldn't catch the SDK half at
 * all, which is where two of the three defects lived.
 */

import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const EMBED_DIR = resolve(__dirname, "..");
const INDEX_PATH = resolve(__dirname, "../../../index.ts");
const CLIENT_PATH = resolve(__dirname, "../../../../../../packages/api-client/src/client.ts");

/** Files under routes/embed that export a Hono router rather than helpers. */
const NON_ROUTER_FILES = new Set(["parse-body.ts", "schedule-helpers.ts"]);

type Operation = { method: string; path: string };

/** `/admin/members/:id` and `/admin/members/{id}` and `/admin/members/${x}` all compare equal. */
function normalize(path: string): string {
  return (
    path
      // A path param always starts a segment, so an interpolation NOT preceded by
      // `/` is a suffix rather than a param — in practice an appended query string
      // (`/waivers/${orgId}/status${query}`). Drop it before params are stubbed,
      // or `status${query}` reads as a `/status/:p` route that does not exist.
      .replace(/(?<!\/)\$\{[^}]*\}/g, "")
      .replace(/\$\{[^}]*\}/g, ":p") // template interpolation
      .replace(/\{[^}]*\}/g, ":p") // OpenAPI-style
      .replace(/:[A-Za-z_][A-Za-z0-9_]*/g, ":p") // named params
      .replace(/\?.*$/, "") // literal query string
      .replace(/\/+$/, "")
  ); // trailing slash (Hono's `/` root mounts at the prefix)
}

function listRouterFiles(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name !== "__tests__") out.push(...listRouterFiles(join(dir, entry.name), rel));
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") && !NON_ROUTER_FILES.has(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

/** `app.route("/api/embed/v1/admin/dues", embedAdminDues)` → prefix keyed by identifier. */
function readMounts(indexSource: string): Map<string, string> {
  const mounts = new Map<string, string>();
  const re = /app\.route\(\s*"(\/api\/embed\/v1[^"]*)"\s*,\s*([A-Za-z0-9_]+)\s*\)/g;
  for (const m of indexSource.matchAll(re)) mounts.set(m[2], m[1]);
  return mounts;
}

/** `embedAdminDues.patch("/:id", …)` → the verbs a router registers on itself. */
function readRegistrations(source: string): Operation[] {
  const ops: Operation[] = [];
  const re = /\b[A-Za-z0-9_]+\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]*)["'`]/g;
  for (const m of source.matchAll(re)) ops.push({ method: m[1].toUpperCase(), path: m[2] });
  return ops;
}

/**
 * Every embed call the SDK makes, as (verb, path).
 *
 * The client builds embed URLs two ways, and both have to be read or the guard
 * has a hole while claiming full coverage:
 *
 *   1. `buildEmbedUrl(this.embedBaseUrl, <path>)` passed to a request helper.
 *      The verb comes from the helper — `postEmbed`/`putEmbed`/`deleteEmbed`/
 *      `getEmbed`/`getEmbedAuthed` — or from `adminEmbed("VERB", …)`.
 *   2. A template literal built inline and handed to a bare `fetch`, which is
 *      how the public `schedule.*` booking methods are written. The verb comes
 *      from that fetch's `method:`, defaulting to GET the way `fetch` does.
 */
function readClientCalls(source: string): Operation[] {
  const HELPER_VERBS: Record<string, string> = {
    getEmbed: "GET",
    getEmbedAuthed: "GET",
    postEmbed: "POST",
    putEmbed: "PUT",
    deleteEmbed: "DELETE",
  };
  const calls: Operation[] = [];

  // Form 1 — via buildEmbedUrl().
  for (const m of source.matchAll(/buildEmbedUrl\(\s*this\.embedBaseUrl,\s*["'`]([^"'`]*)["'`]/g)) {
    const before = source.slice(0, m.index);
    // Nearest preceding helper token wins; adminEmbed carries its verb as arg 1.
    const admin = [...before.matchAll(/\badminEmbed\(\s*"(GET|POST|PATCH|PUT|DELETE)"/g)].pop();
    const helper = [...before.matchAll(/\b(getEmbedAuthed|getEmbed|postEmbed|putEmbed|deleteEmbed)\b/g)].pop();

    const adminAt = admin?.index ?? -1;
    const helperAt = helper?.index ?? -1;
    if (adminAt < 0 && helperAt < 0) continue;

    const method = adminAt > helperAt ? admin?.[1] : HELPER_VERBS[helper?.[1] ?? ""];
    if (method) calls.push({ method, path: m[1] });
  }

  // Form 2 — inline `${this.embedBaseUrl}/api/embed/v1/...` handed to fetch().
  for (const m of source.matchAll(/\$\{this\.embedBaseUrl\}\/api\/embed\/v1([^`]*)`/g)) {
    // The fetch that consumes this URL follows within a few lines; read its
    // `method:` from that window. No method means GET, per the fetch default.
    const after = source.slice(m.index, m.index + 400);
    const method = after.match(/method:\s*"(GET|POST|PATCH|PUT|DELETE)"/)?.[1] ?? "GET";
    calls.push({ method, path: m[1] });
  }

  return calls;
}

const indexSource = readFileSync(INDEX_PATH, "utf8");
const mounts = readMounts(indexSource);

describe("embed router wiring", () => {
  it("mounts every router declared under routes/embed", () => {
    const unmounted: string[] = [];

    for (const file of listRouterFiles(EMBED_DIR)) {
      const source = readFileSync(join(EMBED_DIR, file), "utf8");
      const declared = source.match(/const\s+([A-Za-z0-9_]+)\s*=\s*new Hono\(/)?.[1];
      if (!declared) continue; // helper module that happens to live here
      if (!mounts.has(declared)) unmounted.push(`${file} (${declared})`);
    }

    // `embedAdminGivebutter` sat here for months: handlers on disk, no app.route().
    expect(unmounted).toEqual([]);
  });

  it("resolves every @playaos/api-client embed call to a mounted route with a matching verb", () => {
    const mounted = new Set<string>();
    const pathsOnly = new Set<string>();

    for (const file of listRouterFiles(EMBED_DIR)) {
      const source = readFileSync(join(EMBED_DIR, file), "utf8");
      const declared = source.match(/const\s+([A-Za-z0-9_]+)\s*=\s*new Hono\(/)?.[1];
      const prefix = declared ? mounts.get(declared) : undefined;
      if (!prefix) continue;

      for (const op of readRegistrations(source)) {
        const full = normalize(`${prefix.replace("/api/embed/v1", "")}${op.path}`);
        mounted.add(`${op.method} ${full}`);
        pathsOnly.add(full);
      }
    }

    const missing: string[] = [];
    for (const call of readClientCalls(readFileSync(CLIENT_PATH, "utf8"))) {
      const path = normalize(call.path);
      const key = `${call.method} ${path}`;
      if (mounted.has(key)) continue;
      missing.push(
        pathsOnly.has(path)
          ? `${key} — path is mounted but not for ${call.method} (verb mismatch)`
          : `${key} — no mounted handler`,
      );
    }

    // Verb mismatches are reported distinctly because that is the failure mode a
    // path-only guard misses, and the one that broke member shift signup.
    expect(missing).toEqual([]);
  });
});
