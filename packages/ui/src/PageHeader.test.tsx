import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageHeader } from "./PageHeader";

describe("PageHeader (headless)", () => {
  it("renders title as h1 — anchors the page heading semantics regardless of styling layer", () => {
    render(<PageHeader title="Important Dates" />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Important Dates");
  });

  it("renders subtitle when provided", () => {
    render(<PageHeader title="Members" subtitle="All active members" />);
    expect(screen.getByText("All active members")).toBeInTheDocument();
  });

  it("does not render subtitle wrapper when subtitle is omitted", () => {
    const { container } = render(<PageHeader title="Members" />);
    expect(container.querySelectorAll("p")).toHaveLength(0);
  });

  it("renders actions slot when provided", () => {
    render(<PageHeader title="Members" actions={<button type="button">Add</button>} />);
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
  });
});
