import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { RunHistoryRow } from "@/lib/migration-runs";

import {
  CLEAR_FAILED,
  clearMessage,
  type ImportRunsActions,
  ImportRunsPanel,
  LIST_FAILED,
  runOutcome,
} from "./import-runs-panel";
import { RunActivityProvider, useRunActivity } from "./run-activity";

/** The server's clock with each list: five minutes after the stuck run's last heartbeat. */
const NOW = "2026-11-12T10:06:00.000Z";
const listed = (runs: RunHistoryRow[]) => ({ ok: true as const, runs, now: NOW });

function runRow(overrides: Partial<RunHistoryRow> = {}): RunHistoryRow {
  return {
    id: "run-1",
    kind: "import",
    year: null,
    holder: "user-1",
    status: "done",
    startedAt: "2026-11-12T10:00:00.000Z",
    heartbeatAt: "2026-11-12T10:01:00.000Z",
    endedAt: "2026-11-12T10:02:00.000Z",
    summary: null,
    ...overrides,
  };
}

describe("clearMessage", () => {
  it.each([
    [{ ok: true as const, outcome: "cleared" as const }, "The stuck run was cleared. You can start the import again."],
    [
      { ok: true as const, outcome: "not_stuck" as const },
      "That run is still sending heartbeats, so it was not cleared. Wait for it to finish.",
    ],
    [{ ok: true as const, outcome: "not_running" as const }, "That run had already ended. Nothing changed."],
    [
      { ok: true as const, outcome: "busy" as const },
      "An import is writing for this organization right now, so the run could not be checked. Nothing changed. Try again in a moment.",
    ],
    [{ ok: false as const, error: "No access." }, "No access."],
  ])("says what happened for %j", (result, message) => {
    expect(clearMessage(result)).toBe(message);
  });
});

describe("runOutcome", () => {
  it.each<[Partial<RunHistoryRow>, string]>([
    [{ status: "expired", summary: { cleared_by: "user-2", cleared_at: "x" } }, "Cleared by an operator"],
    [{ summary: { outcome: "budget_exhausted", remaining: 3 } }, "Time limit: 3 table(s) left"],
    [{ kind: "finalize", year: 2026, summary: { outcome: "already_verified" } }, "already verified"],
    [{ status: "failed", summary: { error: "lease_lost" } }, "Error: lease_lost"],
    [{ summary: { tables: 4, inserted: 120, errors: 1 } }, "120 inserted, 1 table errors"],
    [
      { summary: { tables: 4, inserted: 120, errors: 1, partialErrors: 1, partialTables: "member_tags" } },
      "120 inserted, 1 table errors (member_tags wrote rows before failing)",
    ],
    [
      { summary: { action: "record_origin", origin: "https://a.supabase.co", outcome: "origin_recorded" } },
      "Record source project: origin recorded",
    ],
    [
      { kind: "finalize", year: 2026, summary: { outcome: "lifecycle_refused", refusal: "another_year_active" } },
      "lifecycle refused: another year active",
    ],
    // Copilot round fifteen: the history names the prerequisite that blocked the finalize.
    [
      {
        kind: "finalize",
        year: 2026,
        summary: { outcome: "lifecycle_refused", refusal: "another_year_active", activeYear: 2025 },
      },
      "lifecycle refused: another year active (camp year 2025 is active)",
    ],
    [
      {
        kind: "finalize",
        summary: { outcome: "lifecycle_refused", refusal: "year_not_completable", blockedStatus: "finalized" },
      },
      "lifecycle refused: year not completable (the year is finalized)",
    ],
    [
      {
        kind: "finalize",
        summary: { outcome: "lifecycle_refused", refusal: "year_event_unmapped", eventReason: "ambiguous_events" },
      },
      "lifecycle refused: year event unmapped (ambiguous events)",
    ],
    [
      {
        kind: "finalize",
        summary: { outcome: "lifecycle_conflict", refusal: null, conflict: "Year 2027 already exists" },
      },
      "lifecycle conflict: Year 2027 already exists",
    ],
    [
      {
        kind: "finalize",
        summary: { outcome: "source_status_changed", recordedStatus: "archived", sourceStatus: "active" },
      },
      "source status changed: imported as archived, active in the source",
    ],
    [{ status: "running", summary: null }, "In progress"],
    // #2512 review: an import that left rows for a re-run never reads as a clean success.
    [
      {
        status: "done",
        summary: {
          tables: 4,
          inserted: 120,
          errors: 0,
          incomplete: 2,
          incompleteTables: "profiles:camp_years_not_run,fee_assignments:camp_years_failed+held_year",
        },
      },
      "Done, 2 tables incomplete: profiles (camp years not run), fee_assignments (camp years failed, held year). 120 inserted, 0 table errors",
    ],
    [
      {
        status: "done",
        summary: {
          outcome: "budget_exhausted",
          remaining: 1,
          incomplete: 1,
          incompleteTables: "profiles:camp_years_not_run",
        },
      },
      "Done, 1 table incomplete: profiles (camp years not run). Time limit: 1 table(s) left",
    ],
    // An older row has no incomplete fields and renders as before.
    [{ status: "done", summary: { tables: 4, inserted: 120, errors: 0 } }, "120 inserted, 0 table errors"],
    // Copilot r4558809483: a finalize that left rows out as final says which, as the finalize panel does.
    [
      {
        kind: "finalize",
        year: 2026,
        summary: {
          outcome: "verified",
          excluded: 3,
          excludedTables: "shift_signups:parent_event_archived:3:shift",
          excludedSample: "shift_signups:s1,s2,s3",
        },
      },
      "verified 3 shift_signups row(s) were not imported because the event of their shift is archived; they will not be imported.",
    ],
    // A finalize summary written before the exclusion fields renders as before.
    [{ kind: "finalize", year: 2026, summary: { outcome: "verified" } }, "verified"],
    // A malformed entry is skipped; the well-formed one still renders.
    [
      {
        kind: "finalize",
        year: 2026,
        summary: {
          outcome: "verified",
          excluded: 2,
          excludedTables:
            "garbage;meeting_rsvps:parent_event_archived:x:meeting;shifts:other:1:events;meeting_rsvps:parent_event_archived:2:meeting",
        },
      },
      "verified 2 meeting_rsvps row(s) were not imported because the event of their meeting is archived; they will not be imported.",
    ],
  ])("summarizes %j", (overrides, text) => {
    expect(runOutcome(runRow(overrides))).toBe(text);
  });
});

const STUCK = { id: "run-stuck", status: "running" as const, endedAt: null, heartbeatAt: "2026-11-12T10:01:00.000Z" };

describe("ImportRunsPanel", () => {
  it("offers Clear stuck import only on a stuck run, clears it and reloads", async () => {
    const lists = [
      [runRow(STUCK), runRow()],
      [runRow({ id: "run-stuck", status: "expired", summary: { cleared_by: "user-1", cleared_at: "x" } }), runRow()],
    ];
    const actions: ImportRunsActions = {
      listRuns: vi.fn(async () => listed(lists.length > 1 ? (lists.shift() ?? []) : (lists[0] ?? []))),
      clearRun: vi.fn(async () => ({ ok: true as const, outcome: "cleared" as const })),
    };
    render(<ImportRunsPanel actions={actions} />);

    const buttons = await screen.findAllByRole("button", { name: "Clear stuck import" });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0] as HTMLElement);

    expect(actions.clearRun).toHaveBeenCalledWith({ runId: "run-stuck" });
    expect(await screen.findByRole("status")).toHaveTextContent("The stuck run was cleared.");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Clear stuck import" })).toBeNull());
    expect(screen.getByText("Cleared by an operator")).toBeInTheDocument();
  });

  it("names each run's holder, the platform user the lease records", async () => {
    const actions: ImportRunsActions = {
      listRuns: vi.fn(async () => listed([runRow({ holder: "platform-user-7" })])),
      clearRun: vi.fn(),
    };
    render(<ImportRunsPanel actions={actions} />);

    expect(await screen.findByRole("columnheader", { name: "Holder" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "platform-user-7" })).toBeInTheDocument();
  });

  // Copilot round fifteen: stuck is judged against the server's clock, not the browser's.
  it("judges stuck against the server's clock returned with the list", async () => {
    const recent = runRow({ ...STUCK, heartbeatAt: "2026-11-12T10:04:00.000Z" });
    render(<ImportRunsPanel actions={{ listRuns: async () => listed([recent]), clearRun: vi.fn() }} />);

    expect(await screen.findByText("running")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear stuck import" })).toBeNull();
  });

  it("reloads on Refresh, so a new run and a run that went stuck appear", async () => {
    const listRuns = vi
      .fn<ImportRunsActions["listRuns"]>()
      .mockResolvedValueOnce(listed([]))
      .mockResolvedValue(listed([runRow(STUCK)]));
    render(<ImportRunsPanel actions={{ listRuns, clearRun: vi.fn() }} />);
    expect(await screen.findByText("No import has run for this organization.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("button", { name: "Clear stuck import" })).toBeInTheDocument();
    expect(listRuns).toHaveBeenCalledTimes(2);
  });

  it("reloads when the console reports a run ended", async () => {
    const listRuns = vi
      .fn<ImportRunsActions["listRuns"]>()
      .mockResolvedValueOnce(listed([]))
      .mockResolvedValue(listed([runRow({ summary: { outcome: "verified" } })]));
    function EndRun() {
      const { runEnded } = useRunActivity();
      return (
        <button type="button" onClick={runEnded}>
          end run
        </button>
      );
    }
    render(
      <RunActivityProvider>
        <EndRun />
        <ImportRunsPanel actions={{ listRuns, clearRun: vi.fn() }} />
      </RunActivityProvider>,
    );
    expect(await screen.findByText("No import has run for this organization.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "end run" }));

    expect(await screen.findByText("verified")).toBeInTheDocument();
  });

  it("shows a failure instead of loading forever when the list request rejects", async () => {
    render(<ImportRunsPanel actions={{ listRuns: () => Promise.reject(new Error("network")), clearRun: vi.fn() }} />);
    expect(await screen.findByText(LIST_FAILED)).toBeInTheDocument();
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("reports a rejected clear as unknown, reloads the history and re-enables the button", async () => {
    const listRuns = vi.fn(async () => listed([runRow(STUCK)]));
    render(<ImportRunsPanel actions={{ listRuns, clearRun: () => Promise.reject(new Error("network")) }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Clear stuck import" }));

    expect(await screen.findByRole("status")).toHaveTextContent(CLEAR_FAILED);
    expect(CLEAR_FAILED).not.toMatch(/nothing changed/i);
    await waitFor(() => expect(screen.getByRole("button", { name: "Clear stuck import" })).toBeEnabled());
    expect(listRuns).toHaveBeenCalledTimes(2);
  });

  it("shows the list error, and an empty state with no runs", async () => {
    const { unmount } = render(
      <ImportRunsPanel actions={{ listRuns: async () => ({ ok: false, error: "No access." }), clearRun: vi.fn() }} />,
    );
    expect(await screen.findByText("No access.")).toBeInTheDocument();
    unmount();

    render(<ImportRunsPanel actions={{ listRuns: async () => listed([]), clearRun: vi.fn() }} />);
    expect(await screen.findByText("No import has run for this organization.")).toBeInTheDocument();
  });
});
