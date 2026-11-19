import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ConnectMigrationSourceAction, GetSourceSchemaAction } from "@/lib/migration-types";

import { canAdvanceStep, MigrationWizard } from "./migration-wizard";
import type { RecordOrigin } from "./record-origin-section";
import type { ExecuteState, ExecuteTable } from "./wizard-context";

// Navigation test: keep the validator green so the map-fields gate passes once the plan is seeded.
// The real validation logic is covered in migration-mapping-validator.test.ts + map-fields-panel.test.tsx.
vi.mock("@/lib/migration-mapping-validator", () => ({
  validateMappingPlan: () => ({ errors: [], warnings: [] }),
}));

// Navigation test: stub the SSE hook so "Run migration" completes the run synchronously, opening the
// execute-step gate. The real streaming is covered in use-migration-execute.test.ts + execute-panel.test.tsx.
vi.mock("./use-migration-execute", () => ({
  useMigrationExecute: (_url: string, onEvent: (event: { type: string; [k: string]: unknown }) => void) => ({
    run: async () => {
      onEvent({ type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] });
      onEvent({
        type: "table_done",
        result: { targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" },
      });
      onEvent({ type: "run_done", result: { tables: [] } });
    },
    isRunning: false,
  }),
}));

const STEP_LABELS = ["Connect", "Map fields", "Inspect", "Map users", "Execute", "Verify"];

function stubConnect(): ConnectMigrationSourceAction {
  return vi.fn().mockResolvedValue({
    ok: true,
    connection: {
      sessionHandle: "handle",
      tables: [{ name: "profiles", count: 7 }],
      totalTableCount: 1,
      truncated: false,
    },
  });
}

function stubSchema(): GetSourceSchemaAction {
  return vi.fn().mockResolvedValue({ ok: true, tables: [{ name: "members", columns: [] }] });
}

function renderWizard(
  connectAction: ConnectMigrationSourceAction = stubConnect(),
  schemaAction: GetSourceSchemaAction = stubSchema(),
  recordOrigin?: RecordOrigin,
) {
  return render(
    <MigrationWizard
      orgName="Test Camp"
      connectAction={connectAction}
      schemaAction={schemaAction}
      executeUrl="/api/orgs/org-1/migration/execute"
      recordOrigin={recordOrigin}
    />,
  );
}

/** Drive the connect step to a successful connection so the wizard can advance. */
async function connectSource() {
  fireEvent.change(screen.getByLabelText("Project URL"), { target: { value: "https://source.supabase.co" } });
  fireEvent.change(screen.getByLabelText("Service Role Key"), { target: { value: "key" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  await screen.findByText("Source connected");
}

/** From the map-fields step, wait for the seeded plan to validate, then advance. */
async function passMapFields() {
  await screen.findByText(/ready to continue/i);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("MigrationWizard", () => {
  it("renders all six steps with the first one active", () => {
    renderWizard();

    for (let n = 1; n <= 6; n++) {
      expect(screen.getByTestId(`step-${n}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId("step-1")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("step-2")).toHaveAttribute("data-active", "false");

    for (const label of STEP_LABELS) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it("keeps Continue disabled on the connect step until a source connection succeeds", async () => {
    renderWizard();

    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    await connectSource();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  // Copilot round fifteen: a legacy org (id-map rows, no recorded origin) fails every import at
  // Execute, so "Record source project" is reachable as soon as the source is connected.
  it("offers Record source project once connected, without passing Execute", async () => {
    const recordOrigin = vi.fn<RecordOrigin>(async () => ({
      ok: true,
      outcome: "recorded",
      origin: "https://source.supabase.co",
    }));
    renderWizard(stubConnect(), stubSchema(), recordOrigin);
    expect(screen.queryByRole("button", { name: "Record connected project as source" })).toBeNull();

    await connectSource();
    fireEvent.click(screen.getByRole("button", { name: "Record connected project as source" }));

    expect(recordOrigin).toHaveBeenCalledWith({ sessionHandle: "handle" });
    expect(await screen.findByText(/Recorded https:\/\/source\.supabase\.co/)).toBeInTheDocument();
    expect(screen.getByTestId("step-1")).toHaveAttribute("data-active", "true");
  });

  it("advances onto the map-fields step after connecting, marking the connect step completed", async () => {
    renderWizard();
    await connectSource();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByTestId("step-2")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("step-1")).toHaveAttribute("data-completed", "true");
  });

  it("disables Back on the first step and re-enables it after advancing", async () => {
    renderWizard();
    await connectSource();

    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const back = screen.getByRole("button", { name: "Back" });
    expect(back).toBeEnabled();

    fireEvent.click(back);
    expect(screen.getByTestId("step-1")).toHaveAttribute("data-active", "true");
  });

  it("gates the execute step until a run finishes, then runs to Finish without advancing past the end", async () => {
    renderWizard();
    await connectSource();

    fireEvent.click(screen.getByRole("button", { name: "Continue" })); // connect → map-fields
    await passMapFields(); // map-fields → inspect
    fireEvent.click(screen.getByRole("button", { name: "Continue" })); // inspect → map-users
    fireEvent.click(screen.getByRole("button", { name: "Continue" })); // map-users → execute

    // On the execute step Continue is gated until the run finishes.
    expect(screen.getByTestId("step-5")).toHaveAttribute("data-active", "true");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Run migration" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Continue" })); // execute → verify

    const finish = screen.getByRole("button", { name: "Finish" });
    expect(finish).toBeEnabled();
    fireEvent.click(finish);
    expect(screen.getByTestId("step-6")).toHaveAttribute("data-active", "true");
  });
});

const et = (status: ExecuteTable["status"]): ExecuteTable => ({
  targetTable: "profiles",
  sourceTable: "members",
  status,
  read: 0,
  inserted: 0,
  skipped: 0,
});
const exec = (over: Partial<ExecuteState>): ExecuteState => ({ status: "done", tables: [], ...over });

describe("canAdvanceStep", () => {
  it("connect needs a connection; map-fields needs clean validation", () => {
    expect(canAdvanceStep("connect", { connection: null, validation: null, execute: null })).toBe(false);
    expect(canAdvanceStep("connect", { connection: {}, validation: null, execute: null })).toBe(true);
    expect(
      canAdvanceStep("map-fields", {
        connection: {},
        validation: { errors: [{ table: "profiles", column: "email", message: "required" }], warnings: [] },
        execute: null,
      }),
    ).toBe(false);
    expect(
      canAdvanceStep("map-fields", { connection: {}, validation: { errors: [], warnings: [] }, execute: null }),
    ).toBe(true);
  });

  it("execute requires a finished run with every table terminal and no fatal error", () => {
    const base = { connection: {}, validation: null };
    expect(canAdvanceStep("execute", { ...base, execute: null })).toBe(false);
    expect(canAdvanceStep("execute", { ...base, execute: exec({ status: "running", tables: [et("running")] }) })).toBe(
      false,
    );
    // Aborted/partial run — done overall but a table is still pending.
    expect(canAdvanceStep("execute", { ...base, execute: exec({ tables: [et("done"), et("pending")] }) })).toBe(false);
    // Fatal run-level error must be retried first.
    expect(canAdvanceStep("execute", { ...base, execute: exec({ error: "boom" }) })).toBe(false);
    // A run that processed zero tables (empty plan / empty `only`) is not a migration.
    expect(canAdvanceStep("execute", { ...base, execute: exec({ tables: [] }) })).toBe(false);
    // Done with every table terminal (a failed table is re-runnable in-panel) → can advance.
    expect(canAdvanceStep("execute", { ...base, execute: exec({ tables: [et("done"), et("error")] }) })).toBe(true);
  });

  it("verify requires a finished execute run, same as the execute gate", () => {
    const base = { connection: {}, validation: null };
    expect(canAdvanceStep("verify", { ...base, execute: null })).toBe(false);
    expect(canAdvanceStep("verify", { ...base, execute: exec({ status: "running", tables: [et("running")] }) })).toBe(
      false,
    );
    expect(canAdvanceStep("verify", { ...base, execute: exec({ error: "boom" }) })).toBe(false);
    expect(canAdvanceStep("verify", { ...base, execute: exec({ tables: [] }) })).toBe(false);
    expect(canAdvanceStep("verify", { ...base, execute: exec({ tables: [et("done"), et("error")] }) })).toBe(true);
  });

  // Copilot on #2512: a finished run with held rows reaches Verify; finalize checks each year itself.
  it.each([
    ["done", true],
    ["incomplete", true],
    ["error", true],
    ["pending", false],
    ["running", false],
  ] as const)("execute and verify with a %s table: advance %s", (status, advances) => {
    const base = { connection: {}, validation: null };
    const execute = exec({ tables: [et("done"), et(status)] });
    expect(canAdvanceStep("execute", { ...base, execute })).toBe(advances);
    expect(canAdvanceStep("verify", { ...base, execute })).toBe(advances);
  });

  it("other steps advance freely", () => {
    expect(canAdvanceStep("inspect", { connection: null, validation: null, execute: null })).toBe(true);
    expect(canAdvanceStep("map-users", { connection: null, validation: null, execute: null })).toBe(true);
  });
});
