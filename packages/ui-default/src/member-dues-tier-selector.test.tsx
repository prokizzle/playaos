import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MemberDuesTierSelector } from "./member-dues-tier-selector";

const tiers = [
  {
    id: "camp/arbitrary-tier",
    name: "Community",
    amount: 125,
    guideline: "Choose what fits",
    description: "Supports camp",
  },
  {
    id: "different-id",
    name: "Supporter",
    amount: 250,
    disabled: true,
    disabledReasons: ["This tier is not available for your attendance"],
  },
];

describe("MemberDuesTierSelector", () => {
  it("supports arbitrary host tier IDs, controlled selection and amount presentation", () => {
    const select = vi.fn();
    render(
      <MemberDuesTierSelector
        tiers={tiers}
        selectedTier={tiers[0].id}
        onSelect={select}
        formatAmount={(amount) => `EUR ${amount}`}
      />,
    );
    const choice = screen.getByRole("button", { name: /Community/ });
    expect(choice).toHaveAttribute("aria-pressed", "true");
    expect(within(choice).getByText("EUR 125")).toBeInTheDocument();
    fireEvent.click(choice);
    expect(select).toHaveBeenCalledWith("camp/arbitrary-tier");
    expect(screen.getByText("Supports camp")).toBeInTheDocument();
  });

  it("blocks service-disabled choices and associates their supplied reasons", () => {
    const select = vi.fn();
    render(<MemberDuesTierSelector tiers={tiers} selectedTier={null} onSelect={select} />);
    const choice = screen.getByRole("button", { name: /Supporter/ });
    expect(choice).toBeDisabled();
    expect(choice).toHaveAccessibleDescription("This tier is not available for your attendance");
    fireEvent.click(choice);
    expect(select).not.toHaveBeenCalled();
  });

  it("blocks every choice during a host pending state without discarding the selected value", () => {
    const select = vi.fn();
    render(<MemberDuesTierSelector tiers={tiers} selectedTier={tiers[0].id} onSelect={select} disabled />);
    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(screen.getByRole("button", { name: /Community/ })).toHaveAttribute("aria-pressed", "true");
    expect(select).not.toHaveBeenCalled();
  });

  it("keeps reason IDs distinct across independently rendered selectors and supports empty catalogs", () => {
    const { rerender } = render(
      <>
        <MemberDuesTierSelector tiers={tiers} selectedTier={null} onSelect={vi.fn()} />
        <MemberDuesTierSelector tiers={tiers} selectedTier={null} onSelect={vi.fn()} />
      </>,
    );
    const choices = screen.getAllByRole("button", { name: /Supporter/ });
    expect(choices[0].getAttribute("aria-describedby")).not.toBe(choices[1].getAttribute("aria-describedby"));
    rerender(<MemberDuesTierSelector tiers={[]} selectedTier={null} onSelect={vi.fn()} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
