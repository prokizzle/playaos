import { forwardRef } from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";

describe("Button (headless)", () => {
  it("renders children with default type=button (avoids accidental form submit)", () => {
    render(<Button>Click me</Button>);
    const btn = screen.getByRole("button", { name: "Click me" });
    expect(btn).toBeInTheDocument();
    // Default `type="button"` is the safer default — buttons inside a <form>
    // shouldn't accidentally submit just because the consumer forgot the prop.
    expect(btn).toHaveAttribute("type", "button");
  });

  it("loading state implies disabled and swaps content for loadingLabel", () => {
    render(
      <Button loading loadingLabel="Saving…">
        Save
      </Button>,
    );
    expect(screen.queryByText("Save")).not.toBeInTheDocument();
    expect(screen.getByText("Saving…")).toBeInTheDocument();
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("loading without loadingLabel keeps the children but still disables", () => {
    render(<Button loading>Save</Button>);
    expect(screen.getByText("Save")).toBeInTheDocument();
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("forwards onClick when not loading or disabled", () => {
    const handler = vi.fn();
    render(<Button onClick={handler}>Tap</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not fire onClick when loading", () => {
    const handler = vi.fn();
    render(
      <Button loading onClick={handler}>
        Tap
      </Button>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(handler).not.toHaveBeenCalled();
  });

  it("renders the child element when asChild is true", () => {
    render(
      <Button asChild>
        <a href="/orgs/new">Create organization</a>
      </Button>,
    );

    expect(screen.getByRole("link", { name: "Create organization" })).toHaveAttribute("href", "/orgs/new");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("blocks child interaction when asChild is disabled", () => {
    const handler = vi.fn();
    render(
      <Button asChild disabled onClick={handler}>
        <a href="/orgs/new">Create organization</a>
      </Button>,
    );

    const link = screen.getByRole("link", { name: "Create organization" });
    expect(link).toHaveAttribute("aria-disabled", "true");
    expect(link).toHaveAttribute("data-disabled", "");
    expect(link).toHaveAttribute("tabindex", "-1");
    fireEvent.click(link);
    expect(handler).not.toHaveBeenCalled();
  });

  it("blocks child interaction while asChild is loading", () => {
    const handler = vi.fn();
    render(
      <Button asChild loading loadingLabel="Saving…" onClick={handler}>
        <a href="/orgs/new">Create organization</a>
      </Button>,
    );

    const link = screen.getByRole("link", { name: "Saving…" });
    fireEvent.click(link);
    expect(handler).not.toHaveBeenCalled();
  });

  it("accepts outline as a variant hint for styled layers", () => {
    render(<Button variant="outline">Cancel</Button>);

    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("forwards onClick on an asChild child when not blocked", () => {
    const handler = vi.fn();
    render(
      <Button asChild onClick={handler}>
        <a href="/orgs/new">Go</a>
      </Button>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Go" }));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not inject an onClick on a plain asChild child (keeps it RSC-serializable)", () => {
    // No consumer onClick and not disabled/loading → Button must NOT attach
    // its own onClick, so a static Server Component link stays serializable.
    let received: Record<string, unknown> = {};
    const Probe = forwardRef<HTMLAnchorElement, Record<string, unknown>>((props, ref) => {
      received = props;
      return (
        <a ref={ref} href="/orgs/new">
          Go
        </a>
      );
    });
    Probe.displayName = "Probe";
    render(
      <Button asChild>
        <Probe />
      </Button>,
    );
    expect("onClick" in received).toBe(false);
  });
});
