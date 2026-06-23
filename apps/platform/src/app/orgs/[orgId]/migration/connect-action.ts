"use server";

import { z } from "zod/v4";

import { openMigrationSession, sealMigrationSession } from "@/lib/migration-session";
import {
  extractSourceSchema,
  extractTableNames,
  normalizeSourceUrl,
  parseContentRangeCount,
} from "@/lib/migration-source";
import type { ConnectResult, MigrationConnectInput, SourceSchemaResult, SourceTableCount } from "@/lib/migration-types";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

const inputSchema = z.object({
  projectUrl: z.string().url(),
  serviceRoleKey: z.string().min(1),
});

/** Cap how many discovered tables we row-count on connect, to bound request fan-out. */
const TABLE_PREVIEW_LIMIT = 50;

/**
 * Step 1 of the migration wizard: validate that we can reach the source Supabase
 * project with the provided service role key, **discover the source's actual tables**,
 * return a row-count preview, and seal the credentials into an opaque session handle.
 *
 * The source schema is not assumed to match PlayaOS — the source may be a different
 * app (e.g. WAFW) with different table names — so step 1 introspects whatever tables
 * the source exposes rather than asserting PlayaOS's own schema. Mapping the source
 * schema onto PlayaOS happens in the later inspect/map steps.
 *
 * `orgId` is bound server-side (from the route param via `.bind`) — never taken from
 * the client payload — so the sealed handle is always scoped to the org the page is
 * already authorized for. The raw service role key is never persisted and never
 * logged: it is used only for the in-request probe, sealed into the encrypted handle,
 * and drops out of scope when this request returns.
 */
export async function connectMigrationSource(orgId: string, input: MigrationConnectInput): Promise<ConnectResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Enter a valid project URL and a non-empty service role key." };
  }
  const { projectUrl, serviceRoleKey } = parsed.data;

  const baseUrl = normalizeSourceUrl(projectUrl);
  if (!baseUrl) {
    return { ok: false, error: "The project URL must be an https Supabase URL (e.g. https://abcdefgh.supabase.co)." };
  }

  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) return { ok: false, error: "You don't have access to this organization." };

  const discovered = await introspectSourceTables(baseUrl, serviceRoleKey);
  if (!discovered.ok) return { ok: false, error: discovered.error };

  const previewNames = discovered.tables.slice(0, TABLE_PREVIEW_LIMIT);
  const tables: SourceTableCount[] = await Promise.all(
    previewNames.map(async (name) => {
      const probe = await probeTableCount(baseUrl, serviceRoleKey, name);
      // A discovered table should be countable; if a single count hiccups, show the
      // table without a count rather than failing the whole connection.
      return { name, count: probe.ok ? probe.count : null };
    }),
  );

  let sessionHandle: string;
  try {
    sessionHandle = sealMigrationSession({ orgId, projectUrl: baseUrl, serviceRoleKey });
  } catch (err) {
    // Misconfiguration (e.g. MIGRATION_SESSION_SECRET unset) must become an actionable
    // result, not an uncaught rejection the client silently swallows. The seal error
    // never contains the service role key, so it is safe to log.
    // biome-ignore lint/suspicious/noConsole: platform app has no shared logger yet.
    console.error("[migration][connect] failed to seal session handle", err);
    return { ok: false, error: "Could not start the migration session. Contact support if this persists." };
  }
  return {
    ok: true,
    connection: {
      sessionHandle,
      tables,
      totalTableCount: discovered.tables.length,
      truncated: discovered.tables.length > previewNames.length,
    },
  };
}

type IntrospectResult = { ok: true; tables: string[] } | { ok: false; error: string };

type SpecResult = { ok: true; spec: unknown } | { ok: false; error: string };

/**
 * Fetch the source's PostgREST OpenAPI document from the project root, using the same
 * SSRF-safe transport (no redirect follow) + auth + error handling as the connect step.
 * The OpenAPI `definitions` carry both the table names and per-column schema.
 */
async function fetchOpenApiSpec(baseUrl: string, serviceRoleKey: string): Promise<SpecResult> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/rest/v1/`, {
      method: "GET",
      redirect: "manual",
      headers: {
        apikey: serviceRoleKey,
        authorization: `Bearer ${serviceRoleKey}`,
        accept: "application/openapi+json",
      },
    });
  } catch {
    return { ok: false, error: `Could not reach ${baseUrl}. Check the project URL and try again.` };
  }

  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return { ok: false, error: "The source redirected the request; a direct Supabase URL is required." };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, error: "The service role key was rejected. Check the key and try again." };
  }
  if (!response.ok) {
    return { ok: false, error: `The source returned ${response.status} when reading its schema.` };
  }

  try {
    return { ok: true, spec: await response.json() };
  } catch {
    return { ok: false, error: "The source did not return a readable PostgREST schema." };
  }
}

/**
 * Discover the source's exposed table names via the PostgREST root. This is what makes
 * step 1 schema-agnostic — it reports what the source actually has instead of asserting
 * PlayaOS's own table names.
 */
async function introspectSourceTables(baseUrl: string, serviceRoleKey: string): Promise<IntrospectResult> {
  const spec = await fetchOpenApiSpec(baseUrl, serviceRoleKey);
  if (!spec.ok) return spec;
  const tables = extractTableNames(spec.spec);
  if (tables.length === 0) {
    return { ok: false, error: "No tables were found in the source's exposed schema." };
  }
  return { ok: true, tables };
}

/**
 * Read the FULL per-column schema of every source table — uncapped, unlike the connect
 * step's count preview. Reopens the sealed session for the credentials (the raw key never
 * round-trips to the client) and re-introspects. Consumed by the map-fields step to build
 * the source→target mapping.
 *
 * `orgId` is re-validated here (and against the org sealed into the handle), so an
 * arbitrary value can't escalate — but the consumer should still bind it server-side via
 * `connectMigrationSource`-style `.bind(null, orgId)` so the client never supplies it.
 */
export async function getSourceSchema(orgId: string, sessionHandle: string): Promise<SourceSchemaResult> {
  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) return { ok: false, error: "You don't have access to this organization." };

  try {
    // openMigrationSession throws when MIGRATION_SESSION_SECRET is unset — keep it inside
    // the guard so misconfiguration fails closed (matching connectMigrationSource's seal).
    const session = openMigrationSession(sessionHandle);
    if (!session || session.orgId !== orgId) {
      return { ok: false, error: "Your migration session has expired. Reconnect the source and try again." };
    }

    const spec = await fetchOpenApiSpec(session.projectUrl, session.serviceRoleKey);
    if (!spec.ok) return spec;

    const tables = extractSourceSchema(spec.spec);
    if (tables.length === 0) {
      return { ok: false, error: "No tables were found in the source's exposed schema." };
    }
    return { ok: true, tables };
  } catch (err) {
    // Defensive: keep the fail-closed contract if a future parse step can throw. The error
    // never contains the service role key, so it is safe to log.
    // biome-ignore lint/suspicious/noConsole: platform app has no shared logger yet.
    console.error("[migration][schema] failed to read source schema", err);
    return { ok: false, error: "Could not read the source schema. Reconnect the source and try again." };
  }
}

type ProbeResult = { ok: true; count: number } | { ok: false; error: string };

async function probeTableCount(baseUrl: string, serviceRoleKey: string, table: string): Promise<ProbeResult> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/rest/v1/${table}?select=*`, {
      method: "HEAD",
      // Never follow redirects: a 3xx could escape the supabase.co allowlist to an
      // internal host. `manual` surfaces the redirect as an opaque response instead.
      redirect: "manual",
      headers: {
        apikey: serviceRoleKey,
        authorization: `Bearer ${serviceRoleKey}`,
        prefer: "count=exact",
        "range-unit": "items",
        range: "0-0",
      },
    });
  } catch {
    return { ok: false, error: `Could not reach ${baseUrl}. Check the project URL and try again.` };
  }

  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return { ok: false, error: `The source redirected the request for "${table}"; a direct Supabase URL is required.` };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, error: "The service role key was rejected. Check the key and try again." };
  }
  if (response.status === 404) {
    return { ok: false, error: `The source is missing the expected "${table}" table.` };
  }
  // PostgREST count requests answer 206 Partial Content with a Content-Range header.
  if (!response.ok && response.status !== 206) {
    return { ok: false, error: `The source returned ${response.status} for "${table}".` };
  }

  const count = parseContentRangeCount(response.headers.get("content-range"));
  if (count === null) {
    return { ok: false, error: `Could not read the row count for "${table}".` };
  }
  return { ok: true, count };
}
