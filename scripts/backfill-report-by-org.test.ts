import type { TransactionSql } from "postgres";
import { describe, expect, it } from "vitest";

import { addCount, createCountTally, orgReports, retractMapped } from "./backfill-report-by-org";

describe("createCountTally", () => {
  it("counts each row in the run total and in its org", () => {
    const tally = createCountTally();
    addCount(tally.sinkFor("org-b"), "camp_years", "mapped");
    addCount(tally.sinkFor("org-a"), "camp_years", "unresolved");
    addCount(tally.sinkFor("org-a"), "summer_camp_rsvps", "excluded");

    expect(tally.total).toEqual({
      camp_years: { mapped: 1, unresolved: 1, excluded: 0 },
      summer_camp_rsvps: { mapped: 0, unresolved: 0, excluded: 1 },
    });
    // The total keeps first-count order, as the single map did before byOrg.
    expect(Object.keys(tally.total)).toEqual(["camp_years", "summer_camp_rsvps"]);
    expect(tally.byOrg.get("org-a")).toEqual({
      camp_years: { mapped: 0, unresolved: 1, excluded: 0 },
      summer_camp_rsvps: { mapped: 0, unresolved: 0, excluded: 1 },
    });
    expect(tally.byOrg.get("org-b")).toEqual({ camp_years: { mapped: 1, unresolved: 0, excluded: 0 } });
  });

  it("retracts a mapped count only from buckets that have one", () => {
    const tally = createCountTally();
    addCount(tally.sinkFor("org-a"), "member_checklist_progress", "mapped");
    retractMapped(tally.sinkFor("org-b"), "member_checklist_progress");
    retractMapped(tally.sinkFor("org-a"), "member_checklist_progress");

    expect(tally.total.member_checklist_progress?.mapped).toBe(0);
    expect(tally.byOrg.get("org-a")?.member_checklist_progress?.mapped).toBe(0);
    expect(tally.byOrg.get("org-b")?.member_checklist_progress).toBeUndefined();
  });
});

describe("orgReports", () => {
  it("lists every counted org and every org with unresolved mappings, sorted by id", async () => {
    const tally = createCountTally();
    addCount(tally.sinkFor("org-b"), "camp_years", "mapped");
    const tx = (() => Promise.resolve([{ org_id: "org-a", count: 2 }])) as unknown as TransactionSql;

    const reports = await orgReports(tx, tally);

    expect(Object.keys(reports)).toEqual(["org-a", "org-b"]);
    expect(reports["org-a"]).toEqual({ mappings: {}, unresolvedMappings: 2 });
    expect(reports["org-b"]).toEqual({
      mappings: { camp_years: { mapped: 1, unresolved: 0, excluded: 0 } },
      unresolvedMappings: 0,
    });
  });

  it("returns copies, so later counts do not change a report", async () => {
    const tally = createCountTally();
    addCount(tally.sinkFor("org-a"), "camp_years", "mapped");
    const tx = (() => Promise.resolve([])) as unknown as TransactionSql;
    const reports = await orgReports(tx, tally);
    addCount(tally.sinkFor("org-a"), "camp_years", "mapped");

    expect(reports["org-a"]?.mappings.camp_years?.mapped).toBe(1);
  });
});
