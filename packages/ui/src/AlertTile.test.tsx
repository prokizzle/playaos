import { render, screen } from "@testing-library/react";
import { DollarSign } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { AlertTile } from "./AlertTile";

describe("AlertTile (headless)", () => {
  it("renders an anchor when href is provided", () => {
    render(<AlertTile href="/admin/dues" tone="warning" title="3 members unpaid" />);

    expect(screen.getByRole("link", { name: /3 members unpaid/i })).toHaveAttribute("href", "/admin/dues");
  });

  it("passes onClick through to link tiles", () => {
    const onClick = vi.fn();
    render(<AlertTile href="/admin/dues" onClick={onClick} tone="warning" title="3 members unpaid" />);

    screen.getByRole("link", { name: /3 members unpaid/i }).click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("renders a button when onClick is provided without href", () => {
    const onClick = vi.fn();
    render(<AlertTile onClick={onClick} tone="error" title="Retry sync" />);

    screen.getByRole("button", { name: /retry sync/i }).click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("uses caller-provided children as the wrapper when asChild is true", () => {
    const onClick = vi.fn();
    render(
      <AlertTile asChild className="tile" onClick={onClick} tone="info" title="Documents missing">
        <a className="link" href="/member/documents">
          Fallback label
        </a>
      </AlertTile>,
    );

    const link = screen.getByRole("link", { name: /documents missing/i });
    expect(link).toHaveAttribute("href", "/member/documents");
    expect(link).toHaveClass("tile", "link");
    link.click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("renders title, description, icon, and tone metadata", () => {
    render(
      <AlertTile icon={<svg aria-label="Warning icon" />} tone="success" title="All set" description="View details" />,
    );

    expect(screen.getByTestId("alert-tile")).toHaveAttribute("data-tone", "success");
    expect(screen.getByLabelText("Warning icon")).toBeInTheDocument();
    expect(screen.getByText("All set")).toBeInTheDocument();
    expect(screen.getByText("View details")).toBeInTheDocument();
  });

  it("renders Lucide forwardRef icon components", () => {
    render(<AlertTile icon={DollarSign} tone="warning" title="3 members unpaid" />);

    expect(screen.getByTestId("alert-tile-icon").querySelector("svg")).toBeInTheDocument();
  });
});
