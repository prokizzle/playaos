import type { ComponentProps } from "react";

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

describe("PlanLimitAlert snapshots", () => {
  const baseProps: ComponentProps<typeof PlanLimitAlert> = {
    limitName: "members",
    currentCount: 25,
    maxAllowed: 25,
    planName: "Free",
    userRole: "member",
  };

  it("renders correctly for super_admin role (includes upgrade link)", () => {
    const { container } = render(<PlanLimitAlert {...baseProps} userRole="super_admin" />);
    expect(container.firstChild).toMatchSnapshot();
  });

  it("renders correctly for regular member role (shows ask org owner text)", () => {
    const { container } = render(<PlanLimitAlert {...baseProps} userRole="member" />);
    expect(container.firstChild).toMatchSnapshot();
  });

  it("renders correctly for members limit type", () => {
    const { container } = render(
      <PlanLimitAlert limitName="members" currentCount={10} maxAllowed={10} planName="Camp" userRole="admin" />,
    );
    expect(container.firstChild).toMatchSnapshot();
  });
});
