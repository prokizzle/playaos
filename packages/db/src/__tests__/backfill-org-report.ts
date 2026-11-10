import type { MappingCounts, OrgReport } from "../../../../scripts/backfill-report-by-org";

/**
 * The backfill suites assert on their own fixture org's slice of a run's report, not the totals: the
 * run scans every org, and on a stack where other suites already ran, the totals include whatever
 * those suites left behind (playa-0i3qp.11.80).
 */
export function fixtureOrgReport<T extends OrgReport>(report: { byOrg: Record<string, T> }, orgId: string): T {
  const own = report.byOrg[orgId];
  if (!own) throw new Error(`The backfill report has no entry for fixture org ${orgId}`);
  return own;
}

/** The per-org counts summed, to check against a run's totals. */
export function sumOrgMappings(byOrg: Record<string, OrgReport>): MappingCounts {
  const total: MappingCounts = {};
  for (const org of Object.values(byOrg)) {
    for (const [source, count] of Object.entries(org.mappings)) {
      const item = total[source] ?? { mapped: 0, unresolved: 0, excluded: 0 };
      total[source] = {
        mapped: item.mapped + count.mapped,
        unresolved: item.unresolved + count.unresolved,
        excluded: item.excluded + count.excluded,
      };
    }
  }
  return total;
}
