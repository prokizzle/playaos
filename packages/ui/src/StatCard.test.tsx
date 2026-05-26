import { render, screen } from "@testing-library/react";
import { DollarSign } from "lucide-react";
import { describe, expect, it } from "vitest";

import { StatCard } from "./StatCard";

describe("StatCard (headless)", () => {
  it("renders label, value, and supporting text", () => {
    render(<StatCard label="Members" value="42" sub="active" />);

    expect(screen.getByText("Members")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("active")).toBeInTheDocument();
  });

  it("renders a caller-provided icon node", () => {
    render(<StatCard icon={<svg aria-label="Members icon" />} label="Members" value="42" />);

    expect(screen.getByLabelText("Members icon")).toBeInTheDocument();
  });

  it("renders a caller-provided Lucide icon component", () => {
    render(<StatCard icon={DollarSign} label="Payments" value="$1k" />);

    expect(screen.getByTestId("stat-card-icon").querySelector("svg")).toBeInTheDocument();
  });

  it("exposes the variant as a data attribute for styled layers", () => {
    render(<StatCard label="Payments" value="$1k" variant="success" />);

    expect(screen.getByTestId("stat-card")).toHaveAttribute("data-variant", "success");
  });

  it("passes slot classNames through", () => {
    render(
      <StatCard
        icon={<svg aria-label="Members icon" />}
        label="Members"
        value="42"
        sub="active"
        className="outer"
        bodyClassName="body"
        iconClassName="icon"
        labelClassName="label"
        valueClassName="value"
        subClassName="sub"
      />,
    );

    expect(screen.getByTestId("stat-card")).toHaveClass("outer");
    expect(screen.getByTestId("stat-card-body")).toHaveClass("body");
    expect(screen.getByTestId("stat-card-icon")).toHaveClass("icon");
    expect(screen.getByText("Members")).toHaveClass("label");
    expect(screen.getByText("42")).toHaveClass("value");
    expect(screen.getByText("active")).toHaveClass("sub");
  });
});
