import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Badge } from "./Badge";

describe("Badge", () => {
  it("renders the label with tone and size data attributes", () => {
    render(
      <Badge tone="success" size="sm">
        Active
      </Badge>,
    );

    const badge = screen.getByText("Active");
    expect(badge).toHaveAttribute("data-tone", "success");
    expect(badge).toHaveAttribute("data-size", "sm");
  });
});
