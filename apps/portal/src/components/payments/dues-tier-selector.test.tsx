import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DuesTierInfo } from "@/lib/content";

import { DuesTierSelector } from "./dues-tier-selector";

const TIERS: DuesTierInfo[] = [
  { id: "base", name: "Base", amount: 100, guideline: "g1", description: "d1" },
  { id: "supporter", name: "Supporter", amount: 500, guideline: "g2", description: "d2" },
];

describe("DuesTierSelector", () => {
  it("renders the tiers passed in props", () => {
    render(<DuesTierSelector selectedTier={null} onSelect={vi.fn()} tiers={TIERS} />);

    expect(screen.getByText("Base")).toBeInTheDocument();
    expect(screen.getByText("Supporter")).toBeInTheDocument();
    expect(screen.getByText("$100")).toBeInTheDocument();
    expect(screen.getByText("$500")).toBeInTheDocument();
  });

  it("renders nothing (no buttons) when tiers is empty", () => {
    const { container } = render(<DuesTierSelector selectedTier={null} onSelect={vi.fn()} tiers={[]} />);

    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("renders nothing when tiers prop is omitted (no hardcoded fallback)", () => {
    const { container } = render(<DuesTierSelector selectedTier={null} onSelect={vi.fn()} />);

    expect(container.querySelectorAll("button")).toHaveLength(0);
    // sanity: legacy fallback would have shown $995
    expect(screen.queryByText("$995")).not.toBeInTheDocument();
  });
});
