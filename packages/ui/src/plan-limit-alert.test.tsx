import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlanLimitAlert } from "./plan-limit-alert";

describe("PlanLimitAlert", () => {
  it("renders alert with accessible role", () => {
    render(<PlanLimitAlert noun="members" maxAllowed={25} planName="Free" isSuperAdmin={false} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("renders plan name, limit count, and noun", () => {
    render(<PlanLimitAlert noun="events" maxAllowed={10} planName="Camp" isSuperAdmin={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Camp plan allows 10 events");
  });

  it("shows upgrade link for super admin", () => {
    render(<PlanLimitAlert noun="members" maxAllowed={25} planName="Free" isSuperAdmin={true} />);
    const link = screen.getByRole("link", { name: "Upgrade your plan" });
    expect(link).toHaveAttribute("href", "/billing");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows ask-owner text for non-admin", () => {
    render(<PlanLimitAlert noun="members" maxAllowed={25} planName="Free" isSuperAdmin={false} />);
    expect(screen.getByText("Ask your organization owner to upgrade.")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("accepts a custom billingHref", () => {
    render(
      <PlanLimitAlert
        noun="members"
        maxAllowed={5}
        planName="Starter"
        isSuperAdmin={true}
        billingHref="/admin/billing"
      />,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/admin/billing");
  });

  it("applies the className to the container", () => {
    const { container } = render(
      <PlanLimitAlert
        noun="members"
        maxAllowed={5}
        planName="Free"
        isSuperAdmin={false}
        className="alert alert-warning"
      />,
    );
    expect(container.firstChild).toHaveClass("alert", "alert-warning");
  });
});
