import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlanBadge } from "./PlanBadge";

describe("PlanBadge", () => {
  it("normalizes known plan names for display", () => {
    render(<PlanBadge plan="network" />);

    const badge = screen.getByText("Network");
    expect(badge).toHaveAttribute("data-plan", "network");
    expect(badge).toHaveAttribute("data-tone", "success");
  });

  it("maps camp plans to the primary tone", () => {
    render(<PlanBadge plan="camp" />);

    expect(screen.getByText("Camp")).toHaveAttribute("data-tone", "primary");
  });

  it("falls back to Free when plan is empty", () => {
    render(<PlanBadge plan={null} />);

    expect(screen.getByText("Free")).toHaveAttribute("data-plan", "free");
  });
});
