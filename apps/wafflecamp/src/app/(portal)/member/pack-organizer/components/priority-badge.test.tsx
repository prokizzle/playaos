import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PriorityBadge } from "./priority-badge";

describe("PriorityBadge", () => {
  it("renders must priority", () => {
    render(<PriorityBadge priority="must" />);
    expect(screen.getByText("Must")).toHaveClass("badge-error");
  });

  it("renders nice priority", () => {
    render(<PriorityBadge priority="nice" />);
    expect(screen.getByText("Nice")).toHaveClass("badge-warning");
  });

  it("returns null for unknown priority", () => {
    const { container } = render(<PriorityBadge priority="unknown" />);
    expect(container).toBeEmptyDOMElement();
  });
});
