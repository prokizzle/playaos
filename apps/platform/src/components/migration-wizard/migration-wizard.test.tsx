import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ConnectMigrationSourceAction, GetSourceSchemaAction } from "@/lib/migration-types";

import { MigrationWizard } from "./migration-wizard";

// Navigation test: keep the validator green so the map-fields gate passes once the plan is seeded.
// The real validation logic is covered in migration-mapping-validator.test.ts + map-fields-panel.test.tsx.
vi.mock("@/lib/migration-mapping-validator", () => ({
  validateMappingPlan: () => ({ errors: [], warnings: [] }),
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
) {
  return render(<MigrationWizard orgName="Test Camp" connectAction={connectAction} schemaAction={schemaAction} />);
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

  it("keeps Finish clickable on the last step and does not advance past the end", async () => {
    renderWizard();
    await connectSource();

    fireEvent.click(screen.getByRole("button", { name: "Continue" })); // connect → map-fields
    await passMapFields(); // map-fields → inspect
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole("button", { name: /Continue|Finish/ })); // inspect → … → verify
    }

    const finish = screen.getByRole("button", { name: "Finish" });
    expect(finish).toBeEnabled();
    fireEvent.click(finish);
    expect(screen.getByTestId("step-6")).toHaveAttribute("data-active", "true");
  });
});
