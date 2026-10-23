import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AssignmentProgressCard } from "./assignment-progress-card";

describe("AssignmentProgressCard", () => {
  it("renders assigned and total counts", () => {
    render(<AssignmentProgressCard assignedCount={3} totalPackableItems={6} />);
    expect(screen.getByText("3 of 6 items assigned to a bin")).toBeInTheDocument();
  });

  it("shows 100% progress when total is zero", () => {
    render(<AssignmentProgressCard assignedCount={0} totalPackableItems={0} />);
    const progress = screen.getByRole("progressbar");
    expect(progress).toHaveAttribute("value", "100");
  });
});
