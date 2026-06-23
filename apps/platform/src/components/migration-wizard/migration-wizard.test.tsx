import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ConnectMigrationSourceAction } from "@/lib/migration-types";

import { MigrationWizard } from "./migration-wizard";

const STEP_LABELS = ["Connect", "Inspect", "Map users", "Execute", "Verify"];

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

function renderWizard(connectAction: ConnectMigrationSourceAction = stubConnect()) {
  return render(<MigrationWizard orgName="Test Camp" connectAction={connectAction} />);
}

/** Drive step 1 to a successful connection so the wizard can advance. */
async function connectSource() {
  fireEvent.change(screen.getByLabelText("Project URL"), { target: { value: "https://source.supabase.co" } });
  fireEvent.change(screen.getByLabelText("Service Role Key"), { target: { value: "key" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  await screen.findByText("Source connected");
}

describe("MigrationWizard", () => {
  it("renders all five steps with the first one active", () => {
    renderWizard();

    for (let n = 1; n <= 5; n++) {
      expect(screen.getByTestId(`step-${n}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId("step-1")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("step-2")).toHaveAttribute("data-active", "false");

    for (const label of STEP_LABELS) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it("keeps Continue disabled on step 1 until a source connection succeeds", async () => {
    renderWizard();

    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    await connectSource();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("advances on Continue after connecting, marking step 1 completed", async () => {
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

    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByRole("button", { name: /Continue|Finish/ }));
    }

    const finish = screen.getByRole("button", { name: "Finish" });
    expect(finish).toBeEnabled();
    fireEvent.click(finish);
    expect(screen.getByTestId("step-5")).toHaveAttribute("data-active", "true");
  });
});
