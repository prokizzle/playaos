import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StatusTransition } from "./StatusTransition";

const noop = vi.fn();

describe("StatusTransition", () => {
  it("renders a button for each available transition", () => {
    render(
      <StatusTransition
        applicationId="app-1"
        currentStatus="pending"
        availableTransitions={["approved", "rejected"]}
        action={noop}
      />,
    );

    expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject" })).toBeInTheDocument();
  });

  it("calls onTransition on success", async () => {
    const onTransition = vi.fn();
    render(
      <StatusTransition
        applicationId="app-1"
        currentStatus="pending"
        availableTransitions={["approved"]}
        action={vi.fn()}
        onTransition={onTransition}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    // onTransition fires after async action resolves
    await vi.waitFor(() => expect(onTransition).toHaveBeenCalledWith("approved"));
  });

  it("shows confirm for destructive transitions", () => {
    const { container } = render(
      <StatusTransition
        applicationId="app-1"
        currentStatus="pending"
        availableTransitions={["rejected"]}
        action={noop}
      />,
    );

    expect(container.querySelector("dialog")).toBeInTheDocument();
  });

  it("does not show confirm for non-destructive transitions", () => {
    const { container } = render(
      <StatusTransition
        applicationId="app-1"
        currentStatus="pending"
        availableTransitions={["approved"]}
        action={noop}
      />,
    );

    expect(container.querySelector("dialog")).toBeNull();
  });
});
