import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlanCard } from "./plan-card";

describe("PlanCard", () => {
  it("renders plan + expiry read-only with no inputs or buttons", () => {
    render(<PlanCard plan="pro" planExpiresAt="2026-12-31T00:00:00.000Z" />);
    expect(screen.getByText(/pro/i)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("handles a null expiry", () => {
    render(<PlanCard plan="free" planExpiresAt={null} />);
    expect(screen.getByText(/free/i)).toBeInTheDocument();
  });
});
