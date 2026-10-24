import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DuesTierInfo } from "@/lib/content";

import { DuesTierSelector, DuesTierSelectorWithState } from "./dues-tier-selector";

const TIERS: DuesTierInfo[] = [
  { id: "base", name: "Base", amount: 100, guideline: "g1", description: "d1" },
  { id: "supporter", name: "Supporter", amount: 500, guideline: "g2", description: "d2" },
];

describe("DuesTierSelector", () => {
  it("retains host-managed selection while adopting the shared pressed-state control", () => {
    const change = vi.fn();
    render(<DuesTierSelectorWithState tiers={TIERS} initialTier="base" onTierChange={change} />);
    expect(screen.getByRole("button", { name: /Base/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: /Supporter/ }));
    expect(change).toHaveBeenCalledWith("supporter");
    expect(screen.getByRole("button", { name: /Supporter/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Base/ })).toHaveAttribute("aria-pressed", "false");
  });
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

  it("renders all tiers active when no blockedTiers is provided", () => {
    render(<DuesTierSelector selectedTier={null} onSelect={vi.fn()} tiers={TIERS} />);

    for (const button of screen.getAllByRole("button")) {
      expect(button).not.toBeDisabled();
      expect(button.getAttribute("aria-disabled")).toBe("false");
    }
  });

  it("disables a blocked tier and renders its single reason", () => {
    render(
      <DuesTierSelector
        selectedTier={null}
        onSelect={vi.fn()}
        tiers={TIERS}
        blockedTiers={{ supporter: { reasons: ["Pledge a Sherpa shift to unlock"] } }}
      />,
    );

    const supporterButton = screen.getByRole("button", { name: /Supporter/ });
    expect(supporterButton).toBeDisabled();
    expect(supporterButton.getAttribute("aria-disabled")).toBe("true");
    expect(supporterButton.getAttribute("title")).toBe("Pledge a Sherpa shift to unlock");
    expect(screen.getByText("Pledge a Sherpa shift to unlock")).toBeInTheDocument();

    // F7: blocked button is described-by the reasons list, which carries role="note".
    const reasonsId = supporterButton.getAttribute("aria-describedby");
    expect(reasonsId).toBeTruthy();
    const reasonsList = document.getElementById(reasonsId ?? "");
    expect(reasonsList).not.toBeNull();
    expect(reasonsList?.getAttribute("role")).toBe("note");

    // Other tier is still active.
    const baseButton = screen.getByRole("button", { name: /Base/ });
    expect(baseButton).not.toBeDisabled();
    expect(baseButton.getAttribute("aria-describedby")).toBeNull();
  });

  it("renders multiple reasons as separate lines for a blocked tier", () => {
    render(
      <DuesTierSelector
        selectedTier={null}
        onSelect={vi.fn()}
        tiers={TIERS}
        blockedTiers={{
          supporter: { reasons: ["Pledge a Sherpa shift to unlock", "Commit to volunteer hours"] },
        }}
      />,
    );

    expect(screen.getByText("Pledge a Sherpa shift to unlock")).toBeInTheDocument();
    expect(screen.getByText("Commit to volunteer hours")).toBeInTheDocument();

    const supporterButton = screen.getByRole("button", { name: /Supporter/ });
    expect(supporterButton.getAttribute("title")).toBe("Pledge a Sherpa shift to unlock • Commit to volunteer hours");
  });

  it("globally disables every tier when the disabled prop is true", () => {
    render(<DuesTierSelector selectedTier={null} onSelect={vi.fn()} tiers={TIERS} disabled />);

    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled();
      expect(button.getAttribute("aria-disabled")).toBe("true");
    }
  });

  it("calls onSelect when a tier NOT in blockedTiers is clicked", () => {
    const onSelect = vi.fn();
    render(
      <DuesTierSelector
        selectedTier={null}
        onSelect={onSelect}
        tiers={TIERS}
        blockedTiers={{ supporter: { reasons: ["Locked"] } }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Base/ }));
    expect(onSelect).toHaveBeenCalledWith("base");

    fireEvent.click(screen.getByRole("button", { name: /Supporter/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
