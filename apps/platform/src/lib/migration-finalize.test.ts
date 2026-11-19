// @vitest-environment node
/**
 * The operator finalize of one imported camp year (playa-0i3qp.11.5.13): every outcome, which of
 * them complete the year, and that the run's stored summary always names the outcome.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  verified: [] as boolean[],
  intents: new Map<number, { status: string }>(),
  pendingTotal: 0,
  excluded: [] as unknown[],
  projects: new Map<number, string>(),
  requirementYears: new Set<number>(),
  held: false,
  summaries: [] as unknown[],
  fence: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: { transaction: vi.fn(async (work: (tx: unknown) => unknown) => work({ tx: true })) },
}));
const recordImportedYearVerified = vi.fn();
vi.mock("@playa-os/portal-data/settings/camp-year-import-intent", () => ({
  importedYearVerified: vi.fn(async () => state.verified.shift() ?? false),
  recordImportedYearVerified: (...args: unknown[]) => recordImportedYearVerified(...args),
}));
const completeImportedCampYear = vi.fn(
  async (_orgId: string, _year: unknown, options: { onCompleted(tx: unknown, eventId: string): Promise<void> }) => {
    await options.onCompleted({ tx: "complete" }, "event-2026");
  },
);
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle", () => ({
  completeImportedCampYear: (...args: Parameters<typeof completeImportedCampYear>) => completeImportedCampYear(...args),
}));
// The lifecycle's error classes, without loading the settings module and its schema imports.
const errors = vi.hoisted(() => {
  class SettingsError extends Error {
    constructor(
      readonly code: "not_found" | "conflict",
      message: string,
    ) {
      super(message);
    }
  }
  class ImportedYearCompletionError extends SettingsError {
    constructor(
      readonly year: number,
      readonly detail: { refusal: string; [key: string]: unknown },
      message: string,
    ) {
      super(detail.refusal === "year_missing" ? "not_found" : "conflict", message);
    }
  }
  return { SettingsError, ImportedYearCompletionError };
});
vi.mock("@playa-os/portal-data/settings/admin", () => ({ SettingsError: errors.SettingsError }));
vi.mock("@playa-os/portal-data/settings/camp-year-import-completion", () => ({
  ImportedYearCompletionError: errors.ImportedYearCompletionError,
}));
const logError = vi.fn();
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: (...args: unknown[]) => logError(...args) }));
vi.mock("./migration-camp-years", () => ({
  loadIntents: vi.fn(async () => state.intents),
  sourceCampYears: (rows: { year: unknown; status: unknown }[]) =>
    rows.map((row) => ({ year: Number(row.year), status: String(row.status) })),
}));
vi.mock("./migration-year-pending", () => ({
  importedYearPending: vi.fn(async (year: number) => ({
    year,
    pending: state.pendingTotal > 0 ? [{ table: "applications", count: state.pendingTotal, sample: ["a1"] }] : [],
    yearCount: state.pendingTotal,
    orgCount: 0,
    total: state.pendingTotal,
    vanished: [],
    excluded: state.excluded,
  })),
}));
vi.mock("./migration-provenance", () => ({
  loadSourceProjects: vi.fn(async () => state.projects),
  loadYearAttributions: vi.fn(async () => new Map([["shelter_assignments:payer_requests", new Set([2026])]])),
  loadRequirements: vi.fn(async () => [{ sourceTable: "shifts", targetTable: "shifts" }]),
  loadRequirementYears: vi.fn(async () => state.requirementYears),
}));
// The lease: run the work as the real withRun does, recording the summary it would store.
vi.mock("./migration-lease", () => {
  class LeaseHeldError extends Error {}
  class LeaseLostError extends Error {}
  return {
    LeaseHeldError,
    LeaseLostError,
    withRun: vi.fn(
      async (
        options: { summarize(result: unknown): unknown; holder: string; kind: string; year: number },
        work: (run: { fence: unknown }) => Promise<unknown>,
      ) => {
        if (state.held) throw new LeaseHeldError("held");
        const result = await work({ fence: state.fence });
        state.summaries.push({
          holder: options.holder,
          kind: options.kind,
          year: options.year,
          ...(options.summarize(result) as object),
        });
        return result;
      },
    ),
  };
});

import { finalizeImportedYear } from "./migration-finalize";
import { LeaseLostError, withRun } from "./migration-lease";
import { loadRequirements } from "./migration-provenance";
import { UnreadableRequirementError } from "./migration-requirements";
import { importedYearPending } from "./migration-year-pending";

const ORG = "org-1";
const ORIGIN = "https://source-a.supabase.co";
const SOURCE_TABLES = new Set(["camp_years", "shifts"]);
const ports = (rows: { year: number; status: string }[], origin = ORIGIN) => ({
  ports: {
    readSource: vi.fn(async () => rows),
    loadLookup: vi.fn(async () => new Map<string, string>()),
  },
  origin,
  sourceTables: SOURCE_TABLES,
});

beforeEach(() => {
  state.verified = [];
  state.intents = new Map([[2026, { status: "archived" }]]);
  state.pendingTotal = 0;
  state.excluded = [];
  state.projects = new Map([[2026, ORIGIN]]);
  state.requirementYears = new Set([2026]);
  state.held = false;
  state.summaries = [];
  vi.clearAllMocks();
});

describe("finalizeImportedYear", () => {
  it("completes a fully imported year and records it verified, as the acting platform user", async () => {
    const result = await finalizeImportedYear(
      ORG,
      2026,
      "platform-user-1",
      ports([{ year: 2026, status: "archived" }]),
    );

    expect(result).toEqual({ ok: true, outcome: "verified", year: 2026, excluded: [] });
    expect(completeImportedCampYear).toHaveBeenCalledWith(
      ORG,
      { year: 2026, status: "archived" },
      expect.objectContaining({ fence: state.fence }),
    );
    expect(recordImportedYearVerified).toHaveBeenCalledWith({ tx: "complete" }, ORG, 2026, "event-2026");
    expect(state.summaries).toEqual([
      {
        holder: "platform-user-1",
        kind: "finalize",
        year: 2026,
        status: "done",
        summary: {
          outcome: "verified",
          refusal: null,
          pending: 0,
          pendingOrgWide: 0,
          excluded: 0,
          excludedTables: null,
          excludedSample: null,
        },
      },
    ]);
  });

  it("names the rows left out as final in the outcome and in the stored run summary", async () => {
    const excluded = {
      sourceTable: "shift_signups",
      targetTable: "shift_signups",
      parent: "shift",
      reason: "parent_event_archived",
      count: 3,
      sampleIds: ["u1", "u2", "u3"],
    };
    state.excluded = [excluded];

    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]));

    expect(result).toEqual({ ok: true, outcome: "verified", year: 2026, excluded: [excluded] });
    expect(state.summaries).toMatchObject([
      {
        summary: {
          outcome: "verified",
          excluded: 3,
          excludedTables: "shift_signups:parent_event_archived:3:shift",
          excludedSample: "shift_signups:u1,u2,u3",
        },
      },
    ]);
  });

  it("returns already_verified without taking the lease for a year verified before the click", async () => {
    state.verified = [true];

    const result = await finalizeImportedYear(ORG, 2026, "u", ports([]));

    expect(result).toEqual({ ok: true, outcome: "already_verified", year: 2026 });
    expect(withRun).not.toHaveBeenCalled();
  });

  it("re-reads verified under the lease, so a finalize that finished meanwhile is recorded and changes nothing", async () => {
    state.verified = [false, true];

    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]));

    expect(result.outcome).toBe("already_verified");
    expect(completeImportedCampYear).not.toHaveBeenCalled();
    expect(state.summaries).toMatchObject([{ summary: { outcome: "already_verified" } }]);
  });

  it("refuses a year with no import intent", async () => {
    state.intents = new Map();

    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]));

    expect(result).toEqual({ ok: false, outcome: "not_imported", year: 2026 });
    expect(state.summaries).toMatchObject([{ summary: { outcome: "not_imported" } }]);
  });

  it("refuses a year the source no longer has", async () => {
    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2025, status: "archived" }]));

    expect(result).toEqual({ ok: false, outcome: "source_missing", year: 2026 });
    expect(state.summaries).toMatchObject([{ summary: { outcome: "source_missing" } }]);
  });

  it("refuses a year whose source status changed since the import recorded it", async () => {
    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "active" }]));

    expect(result).toEqual({
      ok: false,
      outcome: "source_status_changed",
      year: 2026,
      recorded: "archived",
      source: "active",
    });
    expect(completeImportedCampYear).not.toHaveBeenCalled();
    expect(state.summaries).toMatchObject([
      { summary: { outcome: "source_status_changed", recordedStatus: "archived", sourceStatus: "active" } },
    ]);
  });

  it("verifies against the source's tables and the year attributions the import recorded", async () => {
    await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]));

    expect(importedYearPending).toHaveBeenCalledWith(2026, expect.anything(), {
      sourceTables: SOURCE_TABLES,
      attributions: new Map([["shelter_assignments:payer_requests", new Set([2026])]]),
      requirements: [{ sourceTable: "shifts", targetTable: "shifts" }],
    });
  });

  // Copilot 4548142777: another project's rows would not count as pending.
  it("refuses when the connected source is not the project the year was imported from", async () => {
    const source = ports([{ year: 2026, status: "archived" }], "https://source-b.supabase.co");

    const result = await finalizeImportedYear(ORG, 2026, "u", source);

    expect(result).toEqual({ ok: false, outcome: "source_project_mismatch", year: 2026 });
    expect(source.ports.readSource).not.toHaveBeenCalled();
    expect(completeImportedCampYear).not.toHaveBeenCalled();
    expect(state.summaries).toMatchObject([{ summary: { outcome: "source_project_mismatch" } }]);
  });

  it("refuses a year whose import recorded no source project", async () => {
    state.projects = new Map([[2025, ORIGIN]]);

    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]));

    expect(result).toEqual({ ok: false, outcome: "source_unrecorded", year: 2026 });
    expect(completeImportedCampYear).not.toHaveBeenCalled();
  });

  it("refuses a year imported before a run recorded the tables and fan-outs it used", async () => {
    state.requirementYears = new Set();

    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]));

    expect(result).toEqual({ ok: false, outcome: "requirements_unrecorded", year: 2026 });
    expect(completeImportedCampYear).not.toHaveBeenCalled();
    expect(state.summaries).toMatchObject([{ summary: { outcome: "requirements_unrecorded" } }]);
  });

  // Copilot round seven: an unreadable recorded table is a named refusal, never a skipped table.
  it("refuses, by name, when a recorded requirement cannot be read", async () => {
    vi.mocked(loadRequirements).mockRejectedValueOnce(new UnreadableRequirementError());

    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]));

    expect(result).toEqual({ ok: false, outcome: "requirements_unreadable", year: 2026 });
    expect(importedYearPending).not.toHaveBeenCalled();
    expect(completeImportedCampYear).not.toHaveBeenCalled();
  });

  it("refuses a year with source rows not yet imported, storing the pending count", async () => {
    state.pendingTotal = 4;

    const result = await finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]));

    expect(result).toMatchObject({ ok: false, outcome: "pending", year: 2026, pending: { total: 4 } });
    expect(completeImportedCampYear).not.toHaveBeenCalled();
    expect(state.summaries).toMatchObject([{ summary: { outcome: "pending", pending: 4 } }]);
  });

  it("answers busy when another import or finalize holds the org", async () => {
    state.held = true;

    await expect(finalizeImportedYear(ORG, 2026, "u", ports([]))).resolves.toEqual({
      ok: false,
      outcome: "busy",
      year: 2026,
    });
    expect(logError).not.toHaveBeenCalled();
  });

  // Copilot round fourteen (overview): a lifecycle conflict reached the panel as a generic retry.
  // Copilot round fifteen: the summary keeps the blocking prerequisite, so the history can show it.
  const none = { blockedStatus: null, activeYear: null, eventReason: null };
  it.each([
    [{ refusal: "another_year_active", activeYear: 2025 }, "Year 2025 is already active.", { activeYear: 2025 }],
    [
      { refusal: "year_not_completable", status: "finalized" },
      "Camp year 2026 is finalized",
      { blockedStatus: "finalized" },
    ],
    [
      { refusal: "year_event_unmapped", eventReason: "ambiguous_events" },
      "no mapped event",
      { eventReason: "ambiguous_events" },
    ],
    [{ refusal: "year_missing" }, "Camp year 2026 not found", {}],
  ])("returns the lifecycle's refusal %o by name and stores it", async (detail, message, stored) => {
    completeImportedCampYear.mockRejectedValueOnce(new errors.ImportedYearCompletionError(2026, detail, message));

    await expect(finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]))).resolves.toEqual({
      ok: false,
      outcome: "lifecycle_refused",
      year: 2026,
      refusal: detail,
    });
    expect(state.summaries).toMatchObject([
      { status: "done", summary: { outcome: "lifecycle_refused", refusal: detail.refusal, ...none, ...stored } },
    ]);
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns any other lifecycle conflict with its message", async () => {
    completeImportedCampYear.mockRejectedValueOnce(new errors.SettingsError("conflict", "Year 2027 already exists"));

    await expect(finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]))).resolves.toEqual({
      ok: false,
      outcome: "lifecycle_conflict",
      year: 2026,
      message: "Year 2027 already exists",
    });
    expect(state.summaries).toMatchObject([
      { summary: { outcome: "lifecycle_conflict", refusal: null, conflict: "Year 2027 already exists" } },
    ]);
  });

  it("answers lease_lost when the run was cleared while it ran", async () => {
    completeImportedCampYear.mockRejectedValueOnce(new LeaseLostError("run-1"));

    await expect(finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]))).resolves.toEqual({
      ok: false,
      outcome: "lease_lost",
      year: 2026,
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs and rethrows an unexpected failure", async () => {
    completeImportedCampYear.mockRejectedValueOnce(new Error("lifecycle refused"));

    await expect(finalizeImportedYear(ORG, 2026, "u", ports([{ year: 2026, status: "archived" }]))).rejects.toThrow(
      "lifecycle refused",
    );
    expect(logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "migrationFinalize",
      extra: { orgId: ORG, year: 2026 },
    });
  });
});
