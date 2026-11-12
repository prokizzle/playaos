import "server-only";

import { dbAdmin, type Tx } from "@playa-os/db";
import {
  importedYearVerified,
  recordImportedYearVerified,
} from "@playa-os/portal-data/settings/camp-year-import-intent";
import { completeImportedCampYear } from "@playa-os/portal-data/settings/camp-year-lifecycle";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { loadIntents, sourceCampYears } from "./migration-camp-years";
import { LeaseHeldError, type RunSummary, withRun } from "./migration-lease";
import type { TableMapping } from "./migration-mapping-types";
import {
  loadRequirements,
  loadRequirementYears,
  loadSourceProjects,
  loadYearAttributions,
} from "./migration-provenance";
import { UnreadableRequirementError } from "./migration-requirements";
import type { RunnerPorts } from "./migration-runner";
import { type ImportedYearPending, importedYearPending, type PendingContext } from "./migration-year-pending";

/**
 * The operator finalize under Org > Import (playa-0i3qp.11.5.13): verify one imported camp year
 * against the current source, then move it to its source status and record it verified, so the
 * portal and API stop refusing its terminal steps.
 *
 * Runs under the org's import lease as a 'finalize' run. That run's `migration_runs` row is the
 * audit record: who (holder), org, year, and the outcome in its summary.
 */

export type FinalizeOutcome =
  | { ok: true; outcome: "verified" | "already_verified"; year: number }
  | { ok: false; outcome: "not_imported"; year: number }
  | { ok: false; outcome: "busy"; year: number }
  | { ok: false; outcome: "source_missing"; year: number }
  /** The import recorded no source project for the year: a re-run of the import records it. */
  | { ok: false; outcome: "source_unrecorded"; year: number }
  /** The connected source is not the project the year was imported from. */
  | { ok: false; outcome: "source_project_mismatch"; year: number }
  /** No run recorded the tables and fan-outs it used while the year existed: a re-run records them. */
  | { ok: false; outcome: "requirements_unrecorded"; year: number }
  | { ok: false; outcome: "requirements_unreadable"; year: number }
  | { ok: false; outcome: "source_status_changed"; year: number; recorded: string; source: string }
  | { ok: false; outcome: "pending"; year: number; pending: ImportedYearPending };

/** The run's stored summary: the outcome and counts only. */
function summarize(result: FinalizeOutcome): { status: "done"; summary: RunSummary } {
  return {
    status: "done",
    summary: {
      outcome: result.outcome,
      pending: result.outcome === "pending" ? result.pending.total : 0,
      pendingOrgWide: result.outcome === "pending" ? result.pending.orgCount : 0,
    },
  };
}

const isVerified = (orgId: string, year: number) => dbAdmin.transaction((tx) => importedYearVerified(tx, orgId, year));

/** The connected source, as the operator's migration session reaches it. */
export interface FinalizeSource {
  ports: Pick<RunnerPorts, "readSource" | "loadLookup">;
  /** The session's normalized project origin (`https://<ref>.supabase.co`). */
  origin: string;
  /** The tables the source exposes (schema discovery). */
  sourceTables: ReadonlySet<string>;
}

/**
 * What the org's imports recorded: each year's source project, the year attributions, the tables
 * and fan-outs the runs used, and the years a run recorded those for.
 */
export async function loadImportProvenance(orgId: string) {
  return dbAdmin.transaction(async (tx) => {
    const requirements = await readableRequirements(tx, orgId);
    return {
      projects: await loadSourceProjects(tx, orgId),
      attributions: await loadYearAttributions(tx, orgId),
      // Null when a stored requirement does not parse: finalize refuses, and the listing says so per year.
      requirements,
      requirementYears: await loadRequirementYears(tx, orgId),
    };
  });
}

async function readableRequirements(tx: Tx, orgId: string): Promise<TableMapping[] | null> {
  try {
    return await loadRequirements(tx, orgId);
  } catch (err) {
    if (err instanceof UnreadableRequirementError) return null;
    throw err;
  }
}

/** Whether the connected source is the project `year` was imported from, or null when unrecorded. */
export function sourceMatches(projects: ReadonlyMap<number, string>, year: number, origin: string): boolean | null {
  const recorded = projects.get(year);
  return recorded === undefined ? null : recorded === origin;
}

/**
 * Finalize `year` for `orgId` as `holder` (the platform user's id). `source` reads the source and
 * the id map; it is built per request from the operator's migration session. Idempotent: a verified
 * year returns `already_verified` and changes nothing.
 */
export async function finalizeImportedYear(
  orgId: string,
  year: number,
  holder: string,
  source: FinalizeSource,
): Promise<FinalizeOutcome> {
  const { ports } = source;
  if (await isVerified(orgId, year)) return { ok: true, outcome: "already_verified", year };
  try {
    return await withRun({ orgId, kind: "finalize", year, holder, summarize }, async (run) => {
      // Re-read under the lease: a finalize that finished while this one waited leaves nothing to do.
      if (await isVerified(orgId, year)) return { ok: true, outcome: "already_verified", year };
      const intent = (await loadIntents(orgId)).get(year);
      if (!intent) return { ok: false, outcome: "not_imported", year };

      // Another project's rows would not count as pending, so a year is verified only against its own.
      const provenance = await loadImportProvenance(orgId);
      const matches = sourceMatches(provenance.projects, year, source.origin);
      if (matches === null) return { ok: false, outcome: "source_unrecorded", year };
      if (!matches) return { ok: false, outcome: "source_project_mismatch", year };
      if (!provenance.requirementYears.has(year)) return { ok: false, outcome: "requirements_unrecorded", year };
      if (!provenance.requirements) return { ok: false, outcome: "requirements_unreadable", year };

      const sourceYear = sourceCampYears(await ports.readSource("camp_years"), []).find((y) => y.year === year);
      if (!sourceYear) return { ok: false, outcome: "source_missing", year };
      if (sourceYear.status !== intent.status) {
        return {
          ok: false,
          outcome: "source_status_changed",
          year,
          recorded: intent.status,
          source: sourceYear.status,
        };
      }

      const context: PendingContext = {
        sourceTables: source.sourceTables,
        attributions: provenance.attributions,
        requirements: provenance.requirements,
      };
      const pending = await importedYearPending(year, ports, context);
      if (pending.total > 0) return { ok: false, outcome: "pending", year, pending };

      await completeImportedCampYear(orgId, sourceYear, {
        fence: run.fence,
        onCompleted: (tx, eventId) => recordImportedYearVerified(tx, orgId, year, eventId),
      });
      return { ok: true, outcome: "verified", year };
    });
  } catch (err) {
    if (err instanceof LeaseHeldError) return { ok: false, outcome: "busy", year };
    logError(err, { action: "migrationFinalize", extra: { orgId, year } });
    throw err;
  }
}
