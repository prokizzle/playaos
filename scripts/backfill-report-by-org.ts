import type { TransactionSql } from "postgres";

/**
 * Per-org mapping counts for the event backfill reports (playa-0i3qp.11.80).
 *
 * A backfill run scans every org, so its `mappings` and `cutover` are totals across camps. `byOrg`
 * splits them per org, so an operator can see each camp's result and a test can assert on its own
 * fixture org without counting rows other suites left behind. Every count goes to the run total, in
 * the order the run produces it, and to the org's bucket, so the totals are what they were before.
 */

export interface MappingCount {
  mapped: number;
  unresolved: number;
  excluded: number;
}

export type MappingCounts = Record<string, MappingCount>;

/** Where one row's counts go: the run total and the row's org. */
export interface CountSink {
  total: MappingCounts;
  org: MappingCounts;
}

export interface OrgReport {
  mappings: MappingCounts;
  unresolvedMappings: number;
}

export interface CountTally {
  total: MappingCounts;
  byOrg: Map<string, MappingCounts>;
  sinkFor: (orgId: string) => CountSink;
}

export function createCountTally(): CountTally {
  const total: MappingCounts = {};
  const byOrg = new Map<string, MappingCounts>();
  return {
    total,
    byOrg,
    sinkFor(orgId) {
      let org = byOrg.get(orgId);
      if (!org) {
        org = {};
        byOrg.set(orgId, org);
      }
      return { total, org };
    },
  };
}

function bump(counts: MappingCounts, source: string, status: keyof MappingCount) {
  const item = counts[source] ?? { mapped: 0, unresolved: 0, excluded: 0 };
  counts[source] = item;
  item[status] += 1;
}

export function addCount(sink: CountSink, source: string, status: keyof MappingCount) {
  bump(sink.total, source, status);
  bump(sink.org, source, status);
}

/**
 * Takes back one `mapped` count that a later step downgrades. Each bucket is guarded on its own, as
 * the single total was: a row mapped by an earlier run was never counted, so there is nothing to undo.
 */
export function retractMapped(sink: CountSink, source: string) {
  for (const counts of [sink.total, sink.org]) {
    const item = counts[source];
    if (item && item.mapped > 0) item.mapped -= 1;
  }
}

/**
 * Each org's counts and its unresolved mappings, keyed by org id. An org with unresolved mappings but
 * no rows this run still appears, so a camp's blockers are never hidden.
 */
export async function orgReports(tx: TransactionSql, tally: CountTally): Promise<Record<string, OrgReport>> {
  const rows = await tx<{ org_id: string; count: number }[]>`
    SELECT org_id, count(*)::int AS count FROM public.event_migration_mappings
    WHERE status = 'unresolved' GROUP BY org_id`;
  const unresolved = new Map(rows.map((row) => [row.org_id, Number(row.count)]));
  const orgIds = [...new Set([...tally.byOrg.keys(), ...unresolved.keys()])].sort();
  return Object.fromEntries(
    orgIds.map((orgId) => [
      orgId,
      { mappings: structuredClone(tally.byOrg.get(orgId) ?? {}), unresolvedMappings: unresolved.get(orgId) ?? 0 },
    ]),
  );
}
