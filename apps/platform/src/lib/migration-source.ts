/**
 * Pure helpers for the migration source-connection step. These live outside the
 * `"use server"` connect-action module because a server-action file may only export
 * async functions — sync exports there fail the Turbopack production build.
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
