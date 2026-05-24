import type { OnboardingItem } from "@playa-os/portal-data/onboarding/progress";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { OnboardingChecklist } from "./onboarding-checklist";

const mockItems: OnboardingItem[] = [
  {
    id: "invite_team",
    label: "Invite your leadership team",
    description: "Add admins",
    href: "/admin/members",
    completed: true,
  },
  {
    id: "setup_fees",
    label: "Set up fee tiers",
    description: "Configure pricing",
    href: "/admin/settings/fees",
    completed: false,
  },
  {
    id: "create_shifts",
    label: "Create shift types",
    description: "Define shifts",
    href: "/admin/shifts",
    completed: false,
  },
];

describe("OnboardingChecklist", () => {
  it("renders progress bar with correct count", () => {
    render(<OnboardingChecklist items={mockItems} actions={{ dismiss: vi.fn() }} />);
    expect(screen.getByText("1 of 3 complete")).toBeInTheDocument();
  });

  it("renders all checklist items", () => {
    render(<OnboardingChecklist items={mockItems} actions={{ dismiss: vi.fn() }} />);
    expect(screen.getByText("Invite your leadership team")).toBeInTheDocument();
    expect(screen.getByText("Set up fee tiers")).toBeInTheDocument();
    expect(screen.getByText("Create shift types")).toBeInTheDocument();
  });

  it("shows completed items with data attribute", () => {
    render(<OnboardingChecklist items={mockItems} actions={{ dismiss: vi.fn() }} />);
    const completedItem = screen.getByText("Invite your leadership team").closest("a");
    expect(completedItem).toHaveAttribute("data-completed", "true");
  });

  it("renders dismiss button", () => {
    render(<OnboardingChecklist items={mockItems} actions={{ dismiss: vi.fn() }} />);
    expect(screen.getByText("I'll set up later")).toBeInTheDocument();
  });
});
