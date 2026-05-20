import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StepIndicator } from "./step-indicator";

const STEPS = ["Choose Type", "Name Your Camp", "Invite Team"];

describe("StepIndicator", () => {
  it("renders all step labels", () => {
    render(<StepIndicator steps={STEPS} currentStep={1} />);
    for (const label of STEPS) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("marks the current step as active", () => {
    render(<StepIndicator steps={STEPS} currentStep={2} />);
    const step2 = screen.getByText("Name Your Camp").closest("[data-step]");
    expect(step2).toHaveAttribute("data-active", "true");
  });

  it("marks previous steps as completed", () => {
    render(<StepIndicator steps={STEPS} currentStep={2} />);
    const step1 = screen.getByText("Choose Type").closest("[data-step]");
    expect(step1).toHaveAttribute("data-completed", "true");
  });

  it("marks future steps as inactive", () => {
    render(<StepIndicator steps={STEPS} currentStep={1} />);
    const step3 = screen.getByText("Invite Team").closest("[data-step]");
    expect(step3).toHaveAttribute("data-active", "false");
    expect(step3).toHaveAttribute("data-completed", "false");
  });
});
