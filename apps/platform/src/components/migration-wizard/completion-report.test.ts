import { describe, expect, it } from "vitest";

import { generateCompletionReport, NOT_FINISHED_LINE } from "./completion-report";
import type { ExecuteState } from "./wizard-context";

const ORG = "Test Camp";

function makeExecute(overrides: Partial<ExecuteState> = {}): ExecuteState {
  return {
    status: "done",
    tables: [
      { targetTable: "profiles", sourceTable: "members", status: "done", read: 10, inserted: 9, skipped: 1 },
      { targetTable: "applications", sourceTable: "applications", status: "done", read: 5, inserted: 5, skipped: 0 },
    ],
    ...overrides,
  };
}

describe("generateCompletionReport", () => {
  it("returns null when execute is null", () => {
    expect(generateCompletionReport(null, ORG)).toBeNull();
  });

  it("returns null when execute is still running", () => {
    expect(generateCompletionReport(makeExecute({ status: "running" }), ORG)).toBeNull();
  });

  it("returns null when execute has no tables", () => {
    expect(generateCompletionReport(makeExecute({ tables: [] }), ORG)).toBeNull();
  });

  it("builds a report with per-table counts and totals", () => {
    const report = generateCompletionReport(makeExecute(), ORG);
    expect(report).not.toBeNull();
    expect(report!.orgName).toBe(ORG);
    expect(report!.generatedAt).toBeTruthy();
    expect(report!.tables).toHaveLength(2);
    expect(report!.totals).toEqual({ tables: 2, done: 2, incomplete: 0, error: 0, read: 15, inserted: 14, skipped: 1 });
  });

  it("counts errored tables separately in totals", () => {
    const state = makeExecute({
      tables: [
        { targetTable: "profiles", sourceTable: "members", status: "done", read: 3, inserted: 3, skipped: 0 },
        {
          targetTable: "payments",
          sourceTable: "payments",
          status: "error",
          read: 0,
          inserted: 0,
          skipped: 0,
          error: "FK failure",
        },
      ],
    });
    const report = generateCompletionReport(state, ORG);
    expect(report!.totals.done).toBe(1);
    expect(report!.totals.error).toBe(1);
    expect(report!.tables[1].error).toBe("FK failure");
  });

  it("includes error detail in table entries", () => {
    const state = makeExecute({
      tables: [
        {
          targetTable: "profiles",
          sourceTable: "members",
          status: "error",
          read: 3,
          inserted: 2,
          skipped: 1,
          error: "timeout",
        },
      ],
    });
    const report = generateCompletionReport(state, ORG);
    expect(report!.tables[0].status).toBe("error");
    expect(report!.tables[0].error).toBe("timeout");
  });

  // Copilot (#2512): every table keeps its real terminal status, with an incomplete one's reasons.
  it("keeps each table's done, incomplete or error status, counts and reasons", () => {
    const state = makeExecute({
      tables: [
        { targetTable: "profiles", sourceTable: "members", status: "done", read: 3, inserted: 3, skipped: 0 },
        {
          targetTable: "fee_assignments",
          sourceTable: "fee_assignments",
          status: "incomplete",
          read: 4,
          inserted: 2,
          skipped: 2,
          incompleteReasons: ["held_year"],
          unfinished: ["2 fee_assignments row(s) for 2072 were not imported: camp years held the year."],
        },
        {
          targetTable: "payments",
          sourceTable: "payments",
          status: "error",
          read: 0,
          inserted: 0,
          skipped: 0,
          error: "FK failure",
        },
      ],
    });
    const report = generateCompletionReport(state, ORG);
    expect(report?.tables.map((t) => t.status)).toEqual(["done", "incomplete", "error"]);
    expect(report?.tables[1]).toMatchObject({
      incompleteReasons: ["held_year"],
      unfinished: ["2 fee_assignments row(s) for 2072 were not imported: camp years held the year."],
    });
    expect(report?.totals).toMatchObject({ tables: 3, done: 1, incomplete: 1, error: 1 });
  });

  it("reports a table the run never finished as incomplete, never done", () => {
    const state = makeExecute({
      tables: [
        { targetTable: "profiles", sourceTable: "members", status: "done", read: 3, inserted: 3, skipped: 0 },
        {
          targetTable: "applications",
          sourceTable: "applications",
          status: "running",
          read: 0,
          inserted: 0,
          skipped: 0,
        },
      ],
    });
    const report = generateCompletionReport(state, ORG);
    expect(report?.tables[1]).toMatchObject({ status: "incomplete", unfinished: [NOT_FINISHED_LINE] });
    expect(report?.totals).toMatchObject({ done: 1, incomplete: 1, error: 0 });
  });
});
