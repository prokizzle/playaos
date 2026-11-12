import "server-only";

import { dbAdmin } from "@playa-os/db";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { hasMappings, recordMappings } from "./migration-id-map";
import { LeaseHeldError, LeaseLostError, type RunSummary, withRun } from "./migration-lease";
import { loadOrgOrigin, loadSourceProjects, ORG_SOURCE_KEY } from "./migration-provenance";

/**
 * "Record source project" under Org > Import (playa-0i3qp.11.5.13 PR 2b). An org that imported
 * before the import recorded its origin is refused every later import (`origin_unrecorded`): nothing
 * says which project its ids came from. The operator connects that project and records it here.
 *
 * It binds an unbound org only, and never rebinds: an org with an origin is refused, whichever
 * project is connected. It runs under the org's import lease, so it cannot race an import's
 * `claimImportOrigin`, and that run's `migration_runs` row is the audit record: who (holder), when,
 * and the origin and outcome in its summary (`action: "record_origin"`).
 */

export type RecordOriginOutcome =
  | { ok: true; outcome: "recorded"; origin: string }
  /** The org already has an origin: it is never rebound. */
  | { ok: false; outcome: "origin_recorded"; recorded: string }
  /** The org has no imported rows: its first import records the origin. */
  | { ok: false; outcome: "nothing_imported" }
  /** A year the org imported recorded another project, so the connected one is not its origin. */
  | { ok: false; outcome: "source_project_mismatch"; recorded: string }
  | { ok: false; outcome: "busy" }
  | { ok: false; outcome: "lease_lost" };

function summarize(origin: string) {
  return (result: RecordOriginOutcome): { status: "done"; summary: RunSummary } => ({
    status: "done",
    summary: { action: "record_origin", origin, outcome: result.outcome },
  });
}

/** Bind `orgId` to `origin`, the operator's verified connected project, as `holder`. */
export async function recordOrgOrigin(orgId: string, origin: string, holder: string): Promise<RecordOriginOutcome> {
  try {
    return await withRun({ orgId, kind: "import", year: null, holder, summarize: summarize(origin) }, (run) =>
      dbAdmin.transaction(async (tx): Promise<RecordOriginOutcome> => {
        await run.fence(tx);
        const bound = await loadOrgOrigin(tx, orgId);
        if (bound !== null) return { ok: false, outcome: "origin_recorded", recorded: bound };
        if (!(await hasMappings(tx, orgId))) return { ok: false, outcome: "nothing_imported" };
        const other = [...(await loadSourceProjects(tx, orgId)).values()].find((project) => project !== origin);
        if (other !== undefined) return { ok: false, outcome: "source_project_mismatch", recorded: other };
        await recordMappings(tx, orgId, [{ sourceTable: ORG_SOURCE_KEY, sourceUuid: origin, targetId: orgId }]);
        return { ok: true, outcome: "recorded", origin };
      }),
    );
  } catch (err) {
    if (err instanceof LeaseHeldError) return { ok: false, outcome: "busy" };
    if (err instanceof LeaseLostError) return { ok: false, outcome: "lease_lost" };
    logError(err, { action: "migrationOrigin.record", extra: { orgId } });
    throw err;
  }
}
