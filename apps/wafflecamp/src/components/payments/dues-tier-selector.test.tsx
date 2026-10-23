import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DuesTierSelector } from "./dues-tier-selector";

describe("DuesTierSelector", () => {
  it("shows tax-deductible amounts on each non-base tier", () => {
    render(<DuesTierSelector selectedTier={null} onSelect={vi.fn()} />);

    expect(screen.queryByText("$0 tax-deductible")).not.toBeInTheDocument();
    expect(screen.getByText("$752 tax-deductible")).toBeInTheDocument();
    expect(screen.getByText("$1,752 tax-deductible")).toBeInTheDocument();
    expect(screen.getByText("$2,752 tax-deductible")).toBeInTheDocument();
  });
});
