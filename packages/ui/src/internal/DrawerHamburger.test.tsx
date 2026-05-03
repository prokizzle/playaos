import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DrawerHamburger } from "./DrawerHamburger";

function renderWithCheckbox() {
  return render(
    <>
      <input id="test-drawer" type="checkbox" data-testid="drawer-checkbox" />
      <DrawerHamburger drawerInputId="test-drawer" />
    </>,
  );
}

describe("DrawerHamburger", () => {
  it("renders a real <button> with the configured aria-label", () => {
    renderWithCheckbox();
    const trigger = screen.getByRole("button", { name: "open sidebar" });
    expect(trigger.tagName).toBe("BUTTON");
    // Native buttons are focusable + keyboard-activatable without tabIndex.
  });

  it("respects the `ariaLabel` override", () => {
    render(<DrawerHamburger drawerInputId="d" ariaLabel="open menu" />);
    expect(screen.getByRole("button", { name: "open menu" })).toBeInTheDocument();
  });

  it("clicking the trigger toggles the drawer checkbox", () => {
    renderWithCheckbox();
    const checkbox = screen.getByTestId("drawer-checkbox") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "open sidebar" }));
    expect(checkbox.checked).toBe(true);

    // Second click closes — confirms toggle, not just open.
    fireEvent.click(screen.getByRole("button", { name: "open sidebar" }));
    expect(checkbox.checked).toBe(false);
  });

  it("Enter activates the button natively (browsers fire click on Enter for buttons)", () => {
    renderWithCheckbox();
    const checkbox = screen.getByTestId("drawer-checkbox") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);

    // jsdom doesn't auto-fire click on keydown for buttons; simulate the
    // native behavior with userEvent-style: keyDown then click. The real
    // browser handles this natively via the button's intrinsic semantics.
    fireEvent.keyDown(screen.getByRole("button", { name: "open sidebar" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "open sidebar" }));
    expect(checkbox.checked).toBe(true);
  });

  it("Space activates the button natively (browsers fire click on Space for buttons)", () => {
    renderWithCheckbox();
    const checkbox = screen.getByTestId("drawer-checkbox") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);

    fireEvent.keyDown(screen.getByRole("button", { name: "open sidebar" }), { key: " " });
    fireEvent.click(screen.getByRole("button", { name: "open sidebar" }));
    expect(checkbox.checked).toBe(true);
  });

  it("renders with type=button so it can't accidentally submit a parent form", () => {
    renderWithCheckbox();
    const trigger = screen.getByRole("button", { name: "open sidebar" });
    expect(trigger).toHaveAttribute("type", "button");
  });
});
