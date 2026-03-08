import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlanLimitAlert } from "./plan-limit-alert";

describe("PlanLimitAlert", () => {
  const baseProps = {
    limitName: "members" as const,
    currentCount: 25,
    maxAllowed: 25,
    planName: "Free",
  };

  it("shows upgrade link for super_admin", () => {
    render(<PlanLimitAlert {...baseProps} userRole="super_admin" />);

    expect(screen.getByText(/Free plan allows 25 members/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /upgrade your plan/i });
    expect(link).toHaveAttribute("href", "/billing");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("shows contact owner message for admin", () => {
    render(<PlanLimitAlert {...baseProps} userRole="admin" />);

    expect(screen.getByText(/Free plan allows 25 members/)).toBeInTheDocument();
    expect(screen.getByText(/ask your organization owner/i)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows contact owner message for member", () => {
    render(<PlanLimitAlert {...baseProps} userRole="member" />);

    expect(screen.getByText(/ask your organization owner/i)).toBeInTheDocument();
  });

  it("maps limitName to correct display noun", () => {
    render(<PlanLimitAlert limitName="admins" currentCount={1} maxAllowed={1} planName="Free" userRole="admin" />);
    expect(screen.getByText(/1 admin user/)).toBeInTheDocument();

    render(
      <PlanLimitAlert limitName="broadcasts" currentCount={100} maxAllowed={100} planName="Free" userRole="admin" />,
    );
    expect(screen.getByText(/100 monthly broadcasts/)).toBeInTheDocument();
  });
});
