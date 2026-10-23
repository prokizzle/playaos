import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TransportBadge } from "./transport-badge";

describe("TransportBadge", () => {
  it("renders shipping transport", () => {
    render(<TransportBadge transportType="shipping" />);
    expect(screen.getByText("Shipping")).toHaveClass("badge-info");
  });

  it("renders medium carrying transport", () => {
    render(<TransportBadge transportType="carrying" size="md" />);
    const badge = screen.getByText("Carrying");
    expect(badge).toHaveClass("badge-success");
    expect(badge).not.toHaveClass("badge-sm");
  });
});
