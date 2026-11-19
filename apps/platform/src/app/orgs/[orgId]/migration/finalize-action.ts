"use server";

import { campYears, dbAdmin } from "@playa-os/db";
import { importedYearVerified } from "@playa-os/portal-data/settings/camp-year-import-intent";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod/v4";

import { loadIntents } from "@/lib/migration-camp-years";
import { createRunnerPorts, createSourceReader } from "@/lib/migration-execute";
import {
  type FinalizeOutcome,
  type FinalizeSource,
  finalizeImportedYear,
  loadImportProvenance,
  sourceMatches,
} from "@/lib/migration-finalize";
import { SourceReadError } from "@/lib/migration-run-errors";
import { openMigrationSession } from "@/lib/migration-session";
import {
  extractTableNames,
  fetchOpenApiSpec,
  normalizeSourceUrl,
  type SOURCE_KEY_NOT_SERVICE_ROLE,
  verifyServiceRoleKey,
} from "@/lib/migration-source";
import { type ImportedYearPending, importedYearPending } from "@/lib/migration-year-pending";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

/** One imported camp year as the Org > Import finalize table shows it. */
export interface ImportedYearRow {
  year: number;
  /** The status the import recorded for the year: the one finalize moves it to. */
  recordedStatus: string;
  /** The org's camp_years status now. */
  status: string | null;
  verified: boolean;
  /**
   * Whether the connected source is the project the year was imported from; null when the import
   * recorded none. Finalize refuses unless true.
   */
  sourceMatches: boolean | null;
  /** Whether a run recorded the tables and fan-outs it used while the year existed. */
  requirementsRecorded: boolean;
  /** False when a recorded requirement does not parse: finalize refuses, and nothing is counted. */
  requirementsReadable: boolean;
  /** Null when the requirements could not be read. */
  pending: ImportedYearPending | null;
}

export type ListImportedYearsResult = { ok: true; years: ImportedYearRow[] } | { ok: false; error: string };

const handleSchema = z.object({ sessionHandle: z.string().min(1) });
const finalizeSchema = handleSchema.extend({ year: z.number().int().min(1900).max(9999) });

type Access =
  | { ok: true; userId: string; source: FinalizeSource }
  | { ok: false; error: string; reason?: typeof SOURCE_KEY_NOT_SERVICE_ROLE };

/**
 * Platform admin of the org, with a migration session sealed for it, and the tables its source
 * exposes. A failed schema read (rejected key, outage) refuses: without it an absent table and an
 * unreadable one look alike.
 */
async function access(orgId: string, sessionHandle: string): Promise<Access> {
  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) return { ok: false, error: "You don't have access to this organization." };
  const session = await openMigrationSession(sessionHandle);
  if (!session || session.orgId !== orgId) {
    return { ok: false, error: "Your migration session has expired. Reconnect the source and try again." };
  }
  const origin = normalizeSourceUrl(session.projectUrl);
  if (!origin) return { ok: false, error: "The migration source URL is not a valid Supabase project URL." };
  // Source reads are evidence only from a key that bypasses RLS: re-checked on every request.
  const role = await verifyServiceRoleKey(origin, session.serviceRoleKey);
  if (!role.ok) return role;
  const spec = await fetchOpenApiSpec(origin, session.serviceRoleKey);
  if (!spec.ok) return spec;
  const sourceTables = new Set(extractTableNames(spec.spec));
  if (sourceTables.size === 0) return { ok: false, error: "No tables were found in the source's exposed schema." };

  const ports = createRunnerPorts(session);
  // Certifying a year re-reads each table's keys in a second pass (migration-source-read.ts).
  const verifiedRead = createSourceReader(session, { verify: true });
  // Several years read the same source tables and id maps: read each once per request.
  return {
    ok: true,
    userId: user.id,
    source: {
      ports: {
        readSource: memoized(verifiedRead),
        loadLookup: memoized(ports.loadLookup),
        // Read per call: whether a parent's event is archived is current state, never cached.
        loadParentEvents: ports.loadParentEvents,
        loadArchivedEvents: ports.loadArchivedEvents,
      },
      origin,
      sourceTables,
    },
  };
}

/** `load`, called at most once per key; later calls share the first promise. */
function memoized<T>(load: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const loaded = new Map<string, Promise<T>>();
  return (key) => {
    let value = loaded.get(key);
    if (!value) {
      value = load(key);
      loaded.set(key, value);
    }
    return value;
  };
}

/** The years an import provisioned, each with its status, verified flag and pending rows. */
export async function listImportedYears(
  orgId: string,
  input: { sessionHandle: string },
): Promise<ListImportedYearsResult> {
  const parsed = handleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The request was malformed." };
  const granted = await access(orgId, parsed.data.sessionHandle);
  if (!granted.ok) return granted;

  try {
    return await importedYearRows(orgId, granted.source);
  } catch (err) {
    // A rejected source key or a source outage: report it rather than reject the action.
    logError(err, { action: "migrationListImportedYears", extra: { orgId } });
    if (err instanceof SourceReadError) return { ok: false, error: err.message };
    return { ok: false, error: "The source could not be read. Check the migration source connection and try again." };
  }
}

async function importedYearRows(orgId: string, source: FinalizeSource): Promise<ListImportedYearsResult> {
  const intents = await loadIntents(orgId);
  const years = [...intents.keys()].sort((a, b) => a - b);
  if (years.length === 0) return { ok: true, years: [] };
  const statuses = await dbAdmin
    .select({ year: campYears.year, status: campYears.status })
    .from(campYears)
    .where(and(eq(campYears.orgId, orgId), inArray(campYears.year, years)));
  const { projects, attributions, requirements, requirementYears } = await loadImportProvenance(orgId);
  const context = requirements && { sourceTables: source.sourceTables, attributions, requirements };

  const rows: ImportedYearRow[] = [];
  for (const year of years) {
    rows.push({
      year,
      recordedStatus: intents.get(year)?.status ?? "",
      status: statuses.find((s) => s.year === year)?.status ?? null,
      verified: await dbAdmin.transaction((tx) => importedYearVerified(tx, orgId, year)),
      sourceMatches: sourceMatches(projects, year, source.origin),
      requirementsRecorded: requirementYears.has(year),
      requirementsReadable: context !== null,
      pending: context ? await importedYearPending(year, source.ports, context) : null,
    });
  }
  return { ok: true, years: rows };
}

export type FinalizeYearResult =
  | FinalizeOutcome
  | { ok: false; outcome: "error" | typeof SOURCE_KEY_NOT_SERVICE_ROLE; error: string };

/** Finalize one imported year: platform admins only, under the org's import lease. */
export async function finalizeImportedYearAction(
  orgId: string,
  input: { sessionHandle: string; year: number },
): Promise<FinalizeYearResult> {
  const parsed = finalizeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, outcome: "error", error: "The request was malformed." };
  const granted = await access(orgId, parsed.data.sessionHandle);
  if (!granted.ok) return { ok: false, outcome: granted.reason ?? "error", error: granted.error };
  try {
    return await finalizeImportedYear(orgId, parsed.data.year, granted.userId, granted.source);
  } catch (err) {
    // finalizeImportedYear logged the cause. A read that could not see every source row names it.
    const error =
      err instanceof SourceReadError ? err.message : "Finalizing the year failed. Nothing was changed; try again.";
    return { ok: false, outcome: "error", error };
  }
}
