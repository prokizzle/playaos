import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FinalizeYearResult, ImportedYearRow } from "@/app/orgs/[orgId]/migration/finalize-action";

import {
  FINALIZE_FAILED,
  type FinalizeYearsActions,
  FinalizeYearsPanel,
  finalizeMessage,
  LOAD_FAILED,
} from "./finalize-years-panel";
import { RunActivityProvider, useRunActivity } from "./run-activity";

const nothingPending = (year: number) => ({
  year,
  pending: [],
  yearCount: 0,
  orgCount: 0,
  total: 0,
  vanished: [],
  excluded: [],
});

/** A pending table only a partial legacy requirement holds. */
const legacyHeld = (count: number) => ({
  sourceTable: "shift_signups",
  targetTable: "shift_signups" as const,
  via: "main" as const,
  scope: "year" as const,
  count,
  sampleIds: ["u1", "u2"].slice(0, count),
  reason: "legacy_record" as const,
});

function yearRow(overrides: Partial<ImportedYearRow> & { year: number }): ImportedYearRow {
  return {
    recordedStatus: "archived",
    status: "planning",
    verified: false,
    sourceMatches: true,
    requirementsRecorded: true,
    requirementsReadable: true,
    pending: nothingPending(overrides.year),
    ...overrides,
  };
}

function actionsFor(lists: ImportedYearRow[][], finalized: FinalizeYearResult): FinalizeYearsActions {
  const queue = [...lists];
  return {
    listYears: vi.fn(async () => ({
      ok: true as const,
      years: queue.length > 1 ? (queue.shift() ?? []) : (queue[0] ?? []),
    })),
    finalizeYear: vi.fn(async () => finalized),
  };
}

describe("finalizeMessage", () => {
  it.each<[FinalizeYearResult, string]>([
    [
      { ok: true, outcome: "verified", year: 2026, excluded: [] },
      "Camp year 2026 is verified and finalized to its source status.",
    ],
    [
      {
        ok: true,
        outcome: "verified",
        year: 2026,
        excluded: [
          {
            sourceTable: "shift_signups",
            targetTable: "shift_signups",
            parent: "shift",
            reason: "parent_event_archived",
            count: 2,
            sampleIds: ["u1", "u2"],
          },
        ],
      },
      "Camp year 2026 is verified and finalized to its source status. 2 shift_signups row(s) were not imported because the event of their shift is archived; they will not be imported.",
    ],
    [{ ok: true, outcome: "already_verified", year: 2026 }, "Camp year 2026 was already verified. Nothing changed."],
    [
      {
        ok: false,
        outcome: "pending",
        year: 2026,
        pending: { ...nothingPending(2026), yearCount: 2, orgCount: 1, total: 3 },
      },
      "Camp year 2026 still has 2 source rows of its own and 1 org-wide source rows to import. Re-run those tables, then finalize.",
    ],
    // playa-0i3qp.11.139: rows only a partial legacy requirement holds are named apart, since a
    // re-run does not clear them.
    [
      {
        ok: false,
        outcome: "pending",
        year: 2026,
        pending: { ...nothingPending(2026), yearCount: 2, total: 2, legacyHeld: 2, pending: [legacyHeld(2)] },
      },
      "Camp year 2026 cannot be finalized yet. 2 shift_signups row(s) are held by an import record from an earlier version of the importer; re-running the import does not clear them yet.",
    ],
    [
      {
        ok: false,
        outcome: "pending",
        year: 2026,
        pending: {
          ...nothingPending(2026),
          yearCount: 3,
          orgCount: 1,
          total: 4,
          legacyHeld: 2,
          pending: [legacyHeld(2)],
        },
      },
      "Camp year 2026 still has 1 source rows of its own and 1 org-wide source rows to import. Re-run those tables, then finalize. 2 shift_signups row(s) are held by an import record from an earlier version of the importer; re-running the import does not clear them yet.",
    ],
    [
      { ok: false, outcome: "source_status_changed", year: 2026, recorded: "archived", source: "active" },
      "Camp year 2026 is active in the source but was imported as archived. Nothing changed. A re-import keeps the recorded status, so the source status or the import record has to be reconciled before this year can be finalized.",
    ],
    [
      { ok: false, outcome: "source_missing", year: 2026 },
      "Camp year 2026 is no longer in the source. Nothing changed.",
    ],
    [
      { ok: false, outcome: "source_unrecorded", year: 2026 },
      "The import did not record which source project camp year 2026 came from. Nothing changed. Run the import again from that project, then finalize.",
    ],
    [
      { ok: false, outcome: "source_project_mismatch", year: 2026 },
      "Camp year 2026 was imported from a different source project than the one connected. Nothing changed. Connect the project it was imported from, then finalize.",
    ],
    [
      { ok: false, outcome: "requirements_unrecorded", year: 2026 },
      "Camp year 2026 was imported before the import recorded which tables it used. Nothing changed. Run the import again, then finalize.",
    ],
    [
      { ok: false, outcome: "not_imported", year: 2026 },
      "Camp year 2026 was not opened by an import, so there is nothing to finalize here.",
    ],
    [
      { ok: false, outcome: "busy", year: 2026 },
      "An import or finalize is already running for this organization. Try again when it ends.",
    ],
    // Copilot round fourteen (overview): a lifecycle refusal names the prerequisite that blocks it.
    [
      {
        ok: false,
        outcome: "lifecycle_refused",
        year: 2026,
        refusal: { refusal: "another_year_active", activeYear: 2025 },
      },
      "Camp year 2026 is active in the source, but camp year 2025 is already active here. Nothing changed. Finalize camp year 2025 in the camp's portal under Settings > Camp Years, which does not start the next year, then finalize 2026 here again.",
    ],
    [
      {
        ok: false,
        outcome: "lifecycle_refused",
        year: 2026,
        refusal: { refusal: "year_not_completable", status: "finalized" },
      },
      "Camp year 2026 is finalized here. Finalize completes only an imported planning year, or an active one that is finalized in the source. Nothing changed.",
    ],
    [
      {
        ok: false,
        outcome: "lifecycle_refused",
        year: 2026,
        refusal: { refusal: "year_event_unmapped", eventReason: "ambiguous_events" },
      },
      "Camp year 2026 has no mapped event to verify against (ambiguous_events). Nothing changed. Resolve the year's event, then finalize.",
    ],
    [
      {
        ok: false,
        outcome: "lifecycle_refused",
        year: 2026,
        refusal: { refusal: "year_event_unmapped", eventReason: null },
      },
      "Camp year 2026 has no mapped event to verify against. Nothing changed. Resolve the year's event, then finalize.",
    ],
    [
      { ok: false, outcome: "lifecycle_refused", year: 2026, refusal: { refusal: "year_missing" } },
      "Camp year 2026 no longer exists in this organization, so there is nothing to complete. Nothing changed.",
    ],
    [
      { ok: false, outcome: "lifecycle_conflict", year: 2026, message: "Year 2027 already exists" },
      "Camp year 2026 could not be completed: Year 2027 already exists. Nothing changed.",
    ],
    [
      { ok: false, outcome: "lease_lost", year: 2026 },
      "The finalize of camp year 2026 lost the organization's import lease: the run was cleared or expired. Nothing changed. Reload this page and try again.",
    ],
    [
      { ok: false, outcome: "error", error: "Your migration session expired." } as FinalizeYearResult,
      "Your migration session expired.",
    ],
  ])("says what happened for %j", (result, message) => {
    expect(finalizeMessage(result)).toBe(message);
  });
});

describe("FinalizeYearsPanel", () => {
  // Copilot round twelve: PostgREST has no snapshot, so verification assumes the source is frozen.
  it("tells the operator to freeze source writes before finalizing", async () => {
    render(
      <FinalizeYearsPanel
        sessionHandle="h"
        actions={actionsFor([[yearRow({ year: 2026 })]], { ok: true, outcome: "verified", year: 2026, excluded: [] })}
      />,
    );
    expect(await screen.findByText(/Freeze writes to the source project before you finalize/)).toBeInTheDocument();
  });

  it("enables Finalize only for a year with nothing pending, and lists what a pending year still needs", async () => {
    const pending = {
      year: 2025,
      pending: [
        {
          sourceTable: "applications",
          targetTable: "applications" as const,
          via: "main" as const,
          scope: "year" as const,
          count: 25,
          sampleIds: ["a1", "a2"],
        },
      ],
      yearCount: 25,
      orgCount: 0,
      total: 25,
      vanished: [],
      excluded: [],
    };
    const actions = actionsFor(
      [[yearRow({ year: 2026 }), yearRow({ year: 2025, pending }), yearRow({ year: 2024, verified: true })]],
      { ok: true, outcome: "verified", year: 2026, excluded: [] },
    );
    render(<FinalizeYearsPanel sessionHandle="h" actions={actions} />);

    const buttons = await screen.findAllByRole("button", { name: "Finalize" });
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toBeEnabled();
    expect(buttons[1]).toBeDisabled();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    // Two sample ids of 25 pending: the list is marked as truncated.
    expect(screen.getByRole("listitem")).toHaveTextContent("applications (applications): 25 pending a1, a2…");
  });

  it("disables Finalize, with a note, for a year imported from another project or with no recorded project", async () => {
    const actions = actionsFor(
      [
        [
          yearRow({ year: 2026, sourceMatches: false }),
          yearRow({ year: 2025, sourceMatches: null }),
          yearRow({ year: 2024, requirementsRecorded: false }),
        ],
      ],
      { ok: true, outcome: "verified", year: 2026, excluded: [] },
    );
    render(<FinalizeYearsPanel sessionHandle="h" actions={actions} />);

    const buttons = await screen.findAllByRole("button", { name: "Finalize" });
    expect(buttons.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByText("Imported from a different source project than the one connected.")).toBeInTheDocument();
    expect(screen.getByText("Source project not recorded: run the import again from it.")).toBeInTheDocument();
    expect(screen.getByText("Imported before its tables were recorded: run the import again.")).toBeInTheDocument();
  });

  it("shows a year whose recorded tables cannot be read, with Finalize disabled", async () => {
    const actions = actionsFor([[yearRow({ year: 2026, requirementsReadable: false, pending: null })]], {
      ok: true,
      outcome: "verified",
      year: 2026,
      excluded: [],
    });
    render(<FinalizeYearsPanel sessionHandle="h" actions={actions} />);

    expect(await screen.findByRole("button", { name: "Finalize" })).toBeDisabled();
    expect(
      screen.getByText(
        "A table an import recorded for this organization could not be read, so nothing could be counted.",
      ),
    ).toBeInTheDocument();
  });

  it("names a table pending because the import recorded no camp year for it", async () => {
    const pending = {
      year: 2026,
      pending: [
        {
          sourceTable: "shelter_assignments",
          targetTable: "shelter_payer_requests" as const,
          via: "main" as const,
          scope: "org" as const,
          count: 1,
          sampleIds: ["r1"],
          reason: "no_year_attribution" as const,
        },
      ],
      yearCount: 0,
      orgCount: 1,
      total: 1,
      vanished: [],
      excluded: [],
    };
    render(
      <FinalizeYearsPanel
        sessionHandle="h"
        actions={actionsFor([[yearRow({ year: 2026, pending })]], {
          ok: true,
          outcome: "verified",
          year: 2026,
          excluded: [],
        })}
      />,
    );

    expect(await screen.findByRole("listitem")).toHaveTextContent("no camp year recorded for this table");
  });

  it("shows this year's and the org-wide counts apart, each with its tables", async () => {
    const table = (sourceTable: string, scope: "year" | "org", count: number) => ({
      sourceTable,
      targetTable: sourceTable as "shifts",
      via: "main" as const,
      scope,
      count,
      sampleIds: [`${sourceTable}-1`],
    });
    const pending = {
      year: 2026,
      pending: [table("shifts", "year", 1), table("profiles", "org", 2)],
      yearCount: 1,
      orgCount: 2,
      total: 3,
      vanished: [],
      excluded: [],
    };
    render(
      <FinalizeYearsPanel
        sessionHandle="h"
        actions={actionsFor([[yearRow({ year: 2026, pending })]], {
          ok: true,
          outcome: "verified",
          year: 2026,
          excluded: [],
        })}
      />,
    );

    expect(await screen.findByText("Pending this year")).toBeInTheDocument();
    expect(screen.getByText("Org-wide, blocks every year")).toBeInTheDocument();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual([
      expect.stringContaining("shifts (shifts): 1 pending"),
      expect.stringContaining("profiles (profiles): 2 pending"),
    ]);
    expect(screen.getByRole("cell", { name: "2" })).toBeInTheDocument();
  });

  it("finalizes a year, shows the outcome and reloads the list", async () => {
    const actions = actionsFor([[yearRow({ year: 2026 })], [yearRow({ year: 2026, verified: true })]], {
      ok: true,
      outcome: "verified",
      year: 2026,
      excluded: [],
    });
    render(<FinalizeYearsPanel sessionHandle="h" actions={actions} />);

    fireEvent.click(await screen.findByRole("button", { name: "Finalize" }));

    expect(actions.finalizeYear).toHaveBeenCalledWith({ sessionHandle: "h", year: 2026 });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Camp year 2026 is verified and finalized to its source status.",
    );
    await waitFor(() => expect(screen.getByText("Verified")).toBeInTheDocument());
    expect(actions.listYears).toHaveBeenCalledTimes(2);
  });

  it("shows the list error, and an empty state with no imported years", async () => {
    const failing: FinalizeYearsActions = {
      listYears: vi.fn(async () => ({ ok: false as const, error: "Reconnect the source to list imported years." })),
      finalizeYear: vi.fn(),
    };
    const { unmount } = render(<FinalizeYearsPanel sessionHandle="h" actions={failing} />);
    expect(await screen.findByText("Reconnect the source to list imported years.")).toBeInTheDocument();
    unmount();

    render(
      <FinalizeYearsPanel
        sessionHandle="h"
        actions={actionsFor([[]], { ok: true, outcome: "verified", year: 1, excluded: [] })}
      />,
    );
    expect(await screen.findByText("No imported camp years.")).toBeInTheDocument();
  });

  // Copilot 4547546296: a rejected load must not leave the panel on "Loading…".
  it("shows an error, not Loading…, when the list request rejects", async () => {
    const rejecting: FinalizeYearsActions = {
      listYears: vi.fn(async () => {
        throw new Error("network");
      }),
      finalizeYear: vi.fn(),
    };
    render(<FinalizeYearsPanel sessionHandle="h" actions={rejecting} />);
    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });

  it("reports a rejected finalize, reloads, and re-enables the row", async () => {
    const actions: FinalizeYearsActions = {
      listYears: vi.fn(async () => ({ ok: true as const, years: [yearRow({ year: 2026 })] })),
      finalizeYear: vi.fn(async () => {
        throw new Error("network");
      }),
    };
    render(<FinalizeYearsPanel sessionHandle="h" actions={actions} />);

    fireEvent.click(await screen.findByRole("button", { name: "Finalize" }));

    expect(await screen.findByRole("status")).toHaveTextContent(FINALIZE_FAILED);
    await waitFor(() => expect(actions.listYears).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalize" })).toBeEnabled());
  });

  // Copilot round fifteen: the console's run history reloads after a finalize, and the years reload
  // once "Record source project" ends, since what each year can be finalized against changed.
  it("reports a finalize to the console, and reloads its years once an origin is recorded", async () => {
    const actions = actionsFor([[yearRow({ year: 2026, sourceMatches: null })], [yearRow({ year: 2026 })]], {
      ok: true,
      outcome: "verified",
      year: 2026,
      excluded: [],
    });
    function Console() {
      const { version, originRecorded } = useRunActivity();
      return (
        <>
          <span data-testid="runs-version">{version}</span>
          <button type="button" onClick={originRecorded}>
            origin recorded
          </button>
        </>
      );
    }
    render(
      <RunActivityProvider>
        <Console />
        <FinalizeYearsPanel sessionHandle="h" actions={actions} />
      </RunActivityProvider>,
    );
    expect(await screen.findByText(/Source project not recorded/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "origin recorded" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalize" })).toBeEnabled());
    expect(actions.listYears).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Finalize" }));
    await waitFor(() => expect(screen.getByTestId("runs-version")).toHaveTextContent("2"));
    expect(actions.listYears).toHaveBeenCalledTimes(3);
  });
});
