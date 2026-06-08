import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ActionButton } from "./ActionButton";

const noop = vi.fn();

describe("ActionButton", () => {
  it("renders children render prop", () => {
    render(<ActionButton action={noop}>{({ pending }) => (pending ? "Saving…" : "Save")}</ActionButton>);
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("renders hidden inputs from params", () => {
    render(
      <ActionButton action={noop} params={{ id: "123" }}>
        {() => "Submit"}
      </ActionButton>,
    );
    const input = document.querySelector('input[name="id"]') as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input.value).toBe("123");
  });

  it("renders confirm dialog when confirm prop is set", () => {
    const { container } = render(
      <ActionButton action={noop} confirm="Are you sure?">
        {() => "Delete"}
      </ActionButton>,
    );
    // Confirm dialog exists in DOM (not shown until user clicks)
    expect(container.querySelector("dialog")).toBeInTheDocument();
    expect(screen.getByText("Are you sure?")).toBeInTheDocument();
  });

  it("calls onError when action throws", async () => {
    const onError = vi.fn();
    render(
      <ActionButton action={vi.fn().mockRejectedValue(new Error("DB error"))} onError={onError}>
        {() => "Submit"}
      </ActionButton>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("DB error"));
  });

  it("calls onSuccess when action resolves", async () => {
    const onSuccess = vi.fn();
    render(
      <ActionButton action={vi.fn()} onSuccess={onSuccess}>
        {() => "Submit"}
      </ActionButton>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it("shows error message in alert span", async () => {
    render(<ActionButton action={vi.fn().mockRejectedValue(new Error("Failed"))}>{() => "Submit"}</ActionButton>);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed");
  });

  it("disables button when disabled prop set", () => {
    render(
      <ActionButton action={noop} disabled>
        {() => "Submit"}
      </ActionButton>,
    );
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("handles null params gracefully", () => {
    render(<ActionButton action={noop}>{() => "Submit"}</ActionButton>);
    expect(screen.getByRole("button", { name: "Submit" })).toBeInTheDocument();
  });
});
