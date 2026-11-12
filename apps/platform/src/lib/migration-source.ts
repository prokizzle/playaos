/**
 * Helpers for talking to a migration source's PostgREST API — schema/count parsing plus the shared
 * SSRF-safe transport ({@link migrationSourceFetch}). These live outside the `"use server"`
 * connect-action module because a server-action file may only export async functions — sync exports
 * there fail the Turbopack production build.
 */

import type { SourceColumn, SourceTableSchema } from "./migration-types";

/** The subset of a PostgREST OpenAPI document the migration cares about. */
interface OpenApiSpec {
  definitions?: Record<string, OpenApiDefinition>;
}
interface OpenApiDefinition {
  required?: unknown;
  properties?: Record<string, unknown>;
}

function definitionsOf(spec: unknown): Record<string, OpenApiDefinition> | null {
  const defs = (spec as OpenApiSpec | null)?.definitions;
  // Reject arrays explicitly — `typeof [] === "object"` would otherwise yield numeric keys.
  return defs && typeof defs === "object" && !Array.isArray(defs) ? defs : null;
}

/** Discovered table names from a PostgREST OpenAPI doc, sorted for a deterministic preview. */
export function extractTableNames(spec: unknown): string[] {
  const defs = definitionsOf(spec);
  return defs ? Object.keys(defs).sort((a, b) => a.localeCompare(b)) : [];
}

/**
 * Parse one OpenAPI table definition into the per-column source contract. Column
 * nullability is inferred from the table's `required` list; type/format come from each
 * property's JSON-schema node.
 */
export function parseTableColumns(definition: unknown): SourceColumn[] {
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) return [];
  const def = definition as OpenApiDefinition;
  const properties = def.properties;
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return [];
  const required = new Set(
    Array.isArray(def.required) ? def.required.filter((r): r is string => typeof r === "string") : [],
  );
  return (
    Object.entries(properties)
      .map(([name, schema]) => {
        const prop = (schema && typeof schema === "object" ? schema : {}) as { type?: unknown; format?: unknown };
        return {
          name,
          type: typeof prop.type === "string" ? prop.type : "unknown",
          format: typeof prop.format === "string" ? prop.format : undefined,
          nullable: !required.has(name),
        };
      })
      // Sort for a deterministic mapping contract — OpenAPI property order isn't guaranteed.
      .sort((a, b) => a.name.localeCompare(b.name))
  );
}

/** PostgREST tags each primary-key column's OpenAPI description with this marker. */
const PRIMARY_KEY_MARKER = "<pk/>";

/**
 * The primary-key columns of `table` in a PostgREST OpenAPI doc, sorted; empty when the table is
 * absent or exposes no key (a view, or a table without one).
 */
export function primaryKeyOf(spec: unknown, table: string): string[] {
  const properties = definitionsOf(spec)?.[table]?.properties;
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return [];
  return Object.entries(properties)
    .filter(([, schema]) => {
      const description = (schema as { description?: unknown } | null)?.description;
      return typeof description === "string" && description.includes(PRIMARY_KEY_MARKER);
    })
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b));
}

/** Full per-table column schema from a PostgREST OpenAPI doc (tables sorted by name). */
export function extractSourceSchema(spec: unknown): SourceTableSchema[] {
  const defs = definitionsOf(spec);
  if (!defs) return [];
  return Object.keys(defs)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, columns: parseTableColumns(defs[name]) }));
}

/**
 * Validate + normalize a source project URL to its bare origin, or null if it isn't
 * an acceptable source. The source is always a hosted Supabase project, so we require
 * https + a `*.supabase.co` host and reject anything with a path, query, fragment, or
 * userinfo. This:
 *   - closes the SSRF class (no loopback / link-local 169.254.169.254 / RFC1918 — and
 *     supabase.co DNS isn't attacker-controlled, so no rebinding), and
 *   - prevents a path in the input (e.g. `…/rest/v1`) from doubling into the probe URL.
 * Returns the origin (e.g. `https://abcd.supabase.co`) so callers append `/rest/v1/...`
 * to a clean base.
 */
export function normalizeSourceUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.port) return null; // no explicit port — the allowlist targets the default 443 host
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.endsWith(".supabase.co")) return null;
  // Rebuild the origin from the normalized host so a trailing dot can't survive.
  return `https://${host}`;
}

/** PostgREST `count=exact` answers with `Content-Range: 0-0/123` (or `*\/123`). */
export function parseContentRangeCount(header: string | null): number | null {
  if (!header) return null;
  const slash = header.lastIndexOf("/");
  if (slash === -1) return null;
  const total = header.slice(slash + 1).trim();
  if (total === "" || total === "*") return null;
  const n = Number(total);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Result of a source-transport call: either the validated {@link Response}, or a `reason` for the
 * three failures every PostgREST call must guard against. Callers map the reason to their own message
 * and decide how to read the response (status acceptance + body parsing differ per call site).
 */
export type SourceFetch =
  | { ok: true; response: Response }
  | { ok: false; reason: "unreachable" | "redirected" | "unauthorized" };

interface SourceFetchInit {
  method?: string;
  /** The Supabase API the path is under: PostgREST (`rest/v1`, the default) or GoTrue (`auth/v1`). */
  api?: "rest/v1" | "auth/v1";
  /** Extra request headers (auth headers are always added by this helper). */
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * The single SSRF-safe transport for every migration source request. Builds `${baseUrl}/rest/v1/${path}`
 * with the service-role auth headers and:
 *   - never follows redirects (`redirect: "manual"`), and rejects a 3xx / opaque redirect — a 3xx could
 *     escape the `*.supabase.co` allowlist to an internal host;
 *   - reports a rejected key (401/403) distinctly so callers can surface an auth-specific message.
 * A genuine network failure becomes `unreachable`; an abort is rethrown as-is so it propagates cleanly.
 * The caller interprets the returned response's status + body (200 vs 206 vs 404 vary per endpoint).
 */
export async function migrationSourceFetch(
  baseUrl: string,
  serviceRoleKey: string,
  path: string,
  init: SourceFetchInit = {},
): Promise<SourceFetch> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/${init.api ?? "rest/v1"}/${path}`, {
      method: init.method ?? "GET",
      redirect: "manual",
      signal: init.signal,
      // Caller headers first, then auth — so a caller can never override the service-role credentials.
      headers: { ...init.headers, apikey: serviceRoleKey, authorization: `Bearer ${serviceRoleKey}` },
    });
  } catch (err) {
    // Re-throw a genuine abort (client disconnect) as-is so it propagates cleanly; anything else —
    // including a network error that races a disconnect — is reported as a connectivity failure.
    // Check the error type, not signal.aborted, so a coincident network error isn't mistaken for an abort.
    if (err instanceof Error && err.name === "AbortError") throw err;
    return { ok: false, reason: "unreachable" };
  }

  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return { ok: false, reason: "redirected" };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, reason: "unauthorized" };
  }
  return { ok: true, response };
}

export type SpecResult = { ok: true; spec: unknown } | { ok: false; error: string };

/**
 * Fetch the source's PostgREST OpenAPI document from the project root via the shared SSRF-safe
 * transport. The OpenAPI `definitions` carry both the table names and per-column schema.
 */
export async function fetchOpenApiSpec(
  baseUrl: string,
  serviceRoleKey: string,
  signal?: AbortSignal,
): Promise<SpecResult> {
  const result = await migrationSourceFetch(baseUrl, serviceRoleKey, "", {
    headers: { accept: "application/openapi+json" },
    signal,
  });
  if (!result.ok) {
    if (result.reason === "unreachable") {
      return { ok: false, error: `Could not reach ${baseUrl}. Check the project URL and try again.` };
    }
    if (result.reason === "redirected") {
      return { ok: false, error: "The source redirected the request; a direct Supabase URL is required." };
    }
    return { ok: false, error: "The service role key was rejected. Check the key and try again." };
  }

  if (!result.response.ok) {
    return { ok: false, error: `The source returned ${result.response.status} when reading its schema.` };
  }

  try {
    return { ok: true, spec: await result.response.json() };
  } catch {
    return { ok: false, error: "The source did not return a readable PostgREST schema." };
  }
}

/** Why a source key may not drive an import or a finalize. */
export const SOURCE_KEY_NOT_SERVICE_ROLE = "source_key_not_service_role";

export type ServiceRoleCheck = { ok: true } | { ok: false; reason: typeof SOURCE_KEY_NOT_SERVICE_ROLE; error: string };

/**
 * Whether `serviceRoleKey` is the source project's service-role (or secret) key, playa-0i3qp.11.5.13.
 * A successful PostgREST read does not prove it: an anon or publishable key reads whatever RLS lets
 * it, so an import or a finalize would treat an RLS-filtered source as the whole source. Only a key
 * that bypasses RLS may list auth users, so the probe asks GoTrue's admin API for one user.
 *
 * Fails closed: anything but a 200 (a rejected key, a redirect, an outage, a network error) refuses.
 * Neither the key nor the response body is read into a message or logged; the body is discarded.
 */
export async function verifyServiceRoleKey(baseUrl: string, serviceRoleKey: string): Promise<ServiceRoleCheck> {
  const result = await migrationSourceFetch(baseUrl, serviceRoleKey, "admin/users?page=1&per_page=1", {
    api: "auth/v1",
  });
  if (result.ok) {
    await result.response.body?.cancel().catch(() => undefined);
    if (result.response.status === 200) return { ok: true };
  }
  const rejected = !result.ok && result.reason === "unauthorized";
  return {
    ok: false,
    reason: SOURCE_KEY_NOT_SERVICE_ROLE,
    error: rejected
      ? "The source key is not a service role key: it cannot read the whole source past its row-level security. Connect with the project's service role key."
      : "The source key could not be verified as a service role key. Nothing was read; check the connection and try again.",
  };
}
