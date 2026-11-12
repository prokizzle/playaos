import { useEffect } from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MappingPlan } from "@/lib/migration-mapping-types";
import type { ProgressEvent } from "@/lib/migration-runner";
import type { ConnectionInfo } from "@/lib/migration-types";

const { runSpy } = vi.hoisted(() => ({ runSpy: vi.fn(async () => undefined) }));
vi.mock("./use-migration-execute", () => ({
  useMigrationExecute: () => ({ run: runSpy, isRunning: false }),
}));

import { ExecutePanel } from "./execute-panel";
import type { RecordOrigin } from "./record-origin-section";
import { RunActivityProvider, useRunActivity } from "./run-activity";
import { MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

const CONNECTION: ConnectionInfo = { sessionHandle: "h", tables: [], totalTableCount: 0, truncated: false };
const PLAN: MappingPlan = { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables: [] };

function Harness({
  withState,
  events,
  recordOrigin,
}: {
  withState: boolean;
  events?: ProgressEvent[];
  recordOrigin?: RecordOrigin;
}) {
  const { connection, setConnection, setMappingPlan, applyExecuteEvent } = useMigrationWizard();
  useEffect(() => {
    if (withState && !connection) {
      setConnection(CONNECTION);
      setMappingPlan(PLAN);
      for (const e of events ?? []) applyExecuteEvent(e);
    }
  }, [withState, connection, events, setConnection, setMappingPlan, applyExecuteEvent]);
  if (withState && !connection) return null;
  return <ExecutePanel executeUrl="/exec" recordOrigin={recordOrigin} />;
}

/** The console's run-activity version, so a test sees the run history asked to reload. */
function Version() {
  return <span data-testid="runs-version">{useRunActivity().version}</span>;
}

function renderPanel(opts: { withState: boolean; events?: ProgressEvent[]; recordOrigin?: RecordOrigin }) {
  return render(
    <RunActivityProvider>
      <MigrationWizardProvider>
        <Harness {...opts} />
      </MigrationWizardProvider>
      <Version />
    </RunActivityProvider>,
  );
}

const FAILED_RUN: ProgressEvent[] = [
  {
    type: "run_started",
    tables: [
      { targetTable: "profiles", sourceTable: "members" },
      { targetTable: "payments", sourceTable: "payments" },
    ],
  },
  {
    type: "table_done",
    result: { targetTable: "profiles", sourceTable: "members", read: 4, inserted: 4, skipped: 0, status: "done" },
  },
  { type: "table_error", targetTable: "payments", sourceTable: "payments", error: "boom" },
  { type: "run_done", result: { tables: [] } },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ExecutePanel", () => {
  it("prompts to finish earlier steps without a connection + plan", () => {
    renderPanel({ withState: false });
    expect(screen.getByText(/Complete the connect and map-fields steps first/)).toBeInTheDocument();
  });

  it("runs the full plan when the operator clicks Run migration", async () => {
    renderPanel({ withState: true });
    const button = await screen.findByRole("button", { name: "Run migration" });
    fireEvent.click(button);
    expect(runSpy).toHaveBeenCalledWith({ sessionHandle: "h", plan: PLAN, only: undefined });
    // The run's row ended with the stream: the run history reloads.
    expect(await screen.findByTestId("runs-version")).toHaveTextContent("1");
  });

  // Copilot round fifteen: an org imported before its origin was recorded fails here, so the recovery
  // has to be offered here, not behind the Execute gate.
  it("offers Record source project in the error of a run refused for an unrecorded origin", async () => {
    const recordOrigin = vi.fn<RecordOrigin>(async () => ({
      ok: true,
      outcome: "recorded",
      origin: "https://source.supabase.co",
    }));
    renderPanel({
      withState: true,
      recordOrigin,
      events: [
        { type: "run_failed", error: "The import's source project was not recorded.", reason: "origin_unrecorded" },
      ],
    });

    fireEvent.click(await screen.findByRole("button", { name: "Record connected project as source" }));

    expect(recordOrigin).toHaveBeenCalledWith({ sessionHandle: "h" });
    expect(await screen.findByRole("status")).toHaveTextContent("Recorded https://source.supabase.co");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("does not offer it for a run that failed for another reason", async () => {
    renderPanel({ withState: true, recordOrigin: vi.fn(), events: [{ type: "run_failed", error: "boom" }] });
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(screen.queryByRole("button", { name: "Record connected project as source" })).toBeNull();
  });

  it("renders per-table progress with an error sample and a re-run-failed action", async () => {
    renderPanel({ withState: true, events: FAILED_RUN });

    expect(await screen.findByTestId("execute-row-profiles")).toHaveTextContent("members → profiles");
    expect(screen.getByTestId("execute-row-profiles")).toHaveTextContent("Done");
    const paymentsRow = screen.getByTestId("execute-row-payments");
    expect(paymentsRow).toHaveTextContent("Error");
    expect(paymentsRow).toHaveTextContent("boom");
    expect(screen.getByTestId("execute-summary")).toHaveTextContent("1 of 2 tables did not import");

    fireEvent.click(screen.getByRole("button", { name: "Re-run incomplete (1)" }));
    expect(runSpy).toHaveBeenCalledWith({ sessionHandle: "h", plan: PLAN, only: ["payments"] });
  });

  it("does not claim success when a run finished with a table still pending (aborted/partial)", async () => {
    renderPanel({
      withState: true,
      events: [
        {
          type: "run_started",
          tables: [
            { targetTable: "profiles", sourceTable: "members" },
            { targetTable: "payments", sourceTable: "payments" },
          ],
        },
        {
          type: "table_done",
          result: { targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" },
        },
        // payments never ran (run aborted between tables) — it stays pending.
        { type: "run_done", result: { tables: [] } },
      ],
    });

    const summary = await screen.findByTestId("execute-summary");
    expect(summary).toHaveTextContent("1 of 2 tables did not import");
    expect(summary).not.toHaveTextContent("All");
    fireEvent.click(screen.getByRole("button", { name: "Re-run incomplete (1)" }));
    expect(runSpy).toHaveBeenCalledWith({ sessionHandle: "h", plan: PLAN, only: ["payments"] });
  });

  it("shows a run-level warning that no table result carries", async () => {
    const held = "Camp year 2072 stays planning: camp year 2072 is already active.";
    renderPanel({
      withState: true,
      events: [
        { type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] },
        {
          type: "table_done",
          result: { targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" },
        },
        { type: "run_done", result: { tables: [], warnings: [held] } },
      ],
    });

    expect(await screen.findByTestId("execute-run-warnings")).toHaveTextContent(held);
  });

  it("flags rows where the DB skipped pre-existing records on conflict", async () => {
    renderPanel({
      withState: true,
      events: [
        { type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] },
        // 5 read, 0 pre-skipped, 3 inserted → 2 conflict-dropped (already existed).
        {
          type: "table_done",
          result: { targetTable: "profiles", sourceTable: "members", read: 5, inserted: 3, skipped: 0, status: "done" },
        },
        { type: "run_done", result: { tables: [] } },
      ],
    });
    expect(await screen.findByTestId("execute-conflicts-profiles")).toHaveTextContent("2 already existed");
  });

  it("shows the runner's warnings about source data a finished table did not import", async () => {
    renderPanel({
      withState: true,
      events: [
        {
          type: "run_started",
          tables: [{ targetTable: "givebutter_tier_mappings", sourceTable: "givebutter_active_tier" }],
        },
        {
          type: "table_done",
          result: {
            targetTable: "givebutter_tier_mappings",
            sourceTable: "givebutter_active_tier",
            read: 1,
            inserted: 1,
            skipped: 0,
            status: "done",
            warnings: ["Givebutter selections not migrated: rv_30amp"],
          },
        },
        { type: "run_done", result: { tables: [] } },
      ],
    });
    expect(await screen.findByTestId("execute-warning-givebutter_tier_mappings")).toHaveTextContent(
      "Givebutter selections not migrated: rv_30amp",
    );
  });

  it("shows a success summary when every table imported", async () => {
    renderPanel({
      withState: true,
      events: [
        { type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] },
        {
          type: "table_done",
          result: { targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" },
        },
        { type: "run_done", result: { tables: [] } },
      ],
    });
    expect(await screen.findByTestId("execute-summary")).toHaveTextContent("All 1 tables imported");
  });

  it("surfaces a run-level failure as an alert with a full retry and no success summary", async () => {
    renderPanel({
      withState: true,
      events: [
        { type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] },
        { type: "run_failed", error: "could not seed members" },
      ],
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("could not seed members");
    expect(screen.queryByTestId("execute-summary")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(runSpy).toHaveBeenCalledWith({ sessionHandle: "h", plan: PLAN, only: undefined });
  });
});
