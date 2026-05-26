import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Card } from "./Card";

describe("Card (headless)", () => {
  it("renders children inside a body wrapper", () => {
    render(
      <Card>
        <span>content</span>
      </Card>,
    );
    expect(screen.getByText("content")).toBeInTheDocument();
  });

  it("renders header band when title is provided", () => {
    render(<Card title="Section Title">body</Card>);
    expect(screen.getByRole("heading", { level: 2, name: "Section Title" })).toBeInTheDocument();
  });

  it("does NOT render header band when title/subtitle/actions are all absent", () => {
    const { container } = render(<Card>body</Card>);
    // No <h2> means no header band — the body wrapper alone holds the children.
    expect(container.querySelector("h2")).toBeNull();
  });

  it("renders actions slot in the header band", () => {
    render(
      <Card title="Section" actions={<button type="button">Action</button>}>
        body
      </Card>,
    );
    expect(screen.getByRole("button", { name: "Action" })).toBeInTheDocument();
  });

  it("does not render an empty body wrapper when children are null", () => {
    const { container } = render(
      <Card title="Camp Dust" subtitle="dust.playaos.app">
        {null}
      </Card>,
    );

    expect(container.querySelector('[data-testid="card"]')?.children).toHaveLength(1);
  });
});
