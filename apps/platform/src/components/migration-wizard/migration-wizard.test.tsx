import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MigrationWizard } from "./migration-wizard";

const STEP_LABELS = ["Connect", "Inspect", "Map users", "Execute", "Verify"];

describe("MigrationWizard", () => {
  it("renders all five steps with the first one active", () => {
    render(<MigrationWizard orgName="Test Camp" />);

    for (let n = 1; n <= 5; n++) {
      expect(screen.getByTestId(`step-${n}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId("step-1")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("step-2")).toHaveAttribute("data-active", "false");

    for (const label of STEP_LABELS) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it("advances on Continue, marking the prior step completed", () => {
    render(<MigrationWizard orgName="Test Camp" />);

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByTestId("step-2")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("step-1")).toHaveAttribute("data-completed", "true");
  });

  it("disables Back on the first step and re-enables it after advancing", () => {
    render(<MigrationWizard orgName="Test Camp" />);

    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const back = screen.getByRole("button", { name: "Back" });
    expect(back).toBeEnabled();

    fireEvent.click(back);
    expect(screen.getByTestId("step-1")).toHaveAttribute("data-active", "true");
  });

  it("keeps Finish clickable on the last step and does not advance past the end", () => {
    render(<MigrationWizard orgName="Test Camp" />);

    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    }

    const finish = screen.getByRole("button", { name: "Finish" });
    expect(finish).toBeEnabled();
    fireEvent.click(finish);
    expect(screen.getByTestId("step-5")).toHaveAttribute("data-active", "true");
  });
});
