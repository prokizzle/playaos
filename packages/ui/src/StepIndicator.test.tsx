import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StepIndicator } from "./StepIndicator";

const STEPS = ["Choose Type", "Name Your Camp", "Review"] as const;

describe("StepIndicator", () => {
  it("renders every step label", () => {
    render(<StepIndicator steps={STEPS} currentStep={1} />);

    for (const step of STEPS) {
      expect(screen.getByText(step)).toBeInTheDocument();
    }
  });

  it("marks the current, completed, and future steps", () => {
    render(<StepIndicator steps={STEPS} currentStep={2} />);

    expect(screen.getByTestId("step-1")).toHaveAttribute("data-completed", "true");
    expect(screen.getByTestId("step-2")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("step-3")).toHaveAttribute("data-active", "false");
    expect(screen.getByTestId("step-3")).toHaveAttribute("data-completed", "false");
  });
});
