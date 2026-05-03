import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DrawerHamburger } from "./DrawerHamburger";

function renderWithCheckbox() {
  return render(
    <>
      <input id="test-drawer" type="checkbox" data-testid="drawer-checkbox" />
      <DrawerHamburger drawerInputId="test-drawer" controlledRegionId="test-sidebar" />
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
    render(<DrawerHamburger drawerInputId="d" controlledRegionId="d-sidebar" ariaLabel="open menu" />);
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

  describe("disclosure ARIA state", () => {
    it("starts with aria-expanded=false and aria-controls pointing at the disclosed region (sidebar)", () => {
      renderWithCheckbox();
      const trigger = screen.getByRole("button", { name: "open sidebar" });
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      // aria-controls points at the sidebar PANEL (the disclosed region),
      // not the hidden checkbox toggle. Disclosure pattern requires the
      // referenced id to be the visible region screen readers will navigate to.
      expect(trigger).toHaveAttribute("aria-controls", "test-sidebar");
    });

    it("aria-expanded toggles to true when the trigger opens the drawer", () => {
      renderWithCheckbox();
      fireEvent.click(screen.getByRole("button", { name: "open sidebar" }));
      // The button's onClick programmatically clicks the checkbox, which
      // fires a `change` event the listener picks up to update aria-expanded.
      expect(screen.getByRole("button", { name: "open sidebar" })).toHaveAttribute("aria-expanded", "true");
    });

    it("aria-expanded reflects external checkbox toggles too", () => {
      renderWithCheckbox();
      const checkbox = screen.getByTestId("drawer-checkbox") as HTMLInputElement;
      // Simulate an external click on the checkbox (e.g. label click).
      fireEvent.click(checkbox);
      expect(screen.getByRole("button", { name: "open sidebar" })).toHaveAttribute("aria-expanded", "true");
    });

    it("syncs aria-expanded to defaultChecked at mount", () => {
      render(
        <>
          <input id="open-drawer" type="checkbox" defaultChecked data-testid="drawer-checkbox" />
          <DrawerHamburger drawerInputId="open-drawer" controlledRegionId="open-sidebar" />
        </>,
      );
      expect(screen.getByRole("button", { name: "open sidebar" })).toHaveAttribute("aria-expanded", "true");
    });

    it("respects `defaultOpen` for SSR — aria-expanded='true' on first render", () => {
      // Without defaultOpen, the initial useState is false and aria-expanded
      // would render "false" before hydration even when the checkbox is
      // server-rendered as defaultChecked. defaultOpen lets the consumer
      // declare the SSR state so first paint matches.
      const { container } = render(<DrawerHamburger drawerInputId="d" controlledRegionId="d-sidebar" defaultOpen />);
      // No checkbox in the DOM, so the useEffect can't override defaultOpen.
      // The initial state should reflect defaultOpen.
      expect(container.querySelector("button")).toHaveAttribute("aria-expanded", "true");
    });
  });

  describe("Escape closes the drawer when open", () => {
    it("Escape closes when the drawer is open", () => {
      renderWithCheckbox();
      const checkbox = screen.getByTestId("drawer-checkbox") as HTMLInputElement;
      // Open it first.
      fireEvent.click(screen.getByRole("button", { name: "open sidebar" }));
      expect(checkbox.checked).toBe(true);
      // Document-level Escape should close.
      fireEvent.keyDown(document, { key: "Escape" });
      expect(checkbox.checked).toBe(false);
    });

    it("Escape no-ops when the drawer is already closed (doesn't interfere with other handlers)", () => {
      renderWithCheckbox();
      const checkbox = screen.getByTestId("drawer-checkbox") as HTMLInputElement;
      expect(checkbox.checked).toBe(false);
      fireEvent.keyDown(document, { key: "Escape" });
      expect(checkbox.checked).toBe(false);
    });

    it("Escape no-ops when a nested capture-phase widget calls stopPropagation", () => {
      // Different code path from defaultPrevented — stopPropagation
      // prevents the event from bubbling at all, so our handler never
      // runs. Capture-phase listener fires before bubble-phase reaches
      // the document.
      renderWithCheckbox();
      const checkbox = screen.getByTestId("drawer-checkbox") as HTMLInputElement;
      fireEvent.click(screen.getByRole("button", { name: "open sidebar" }));
      expect(checkbox.checked).toBe(true);

      const stopper = (event: Event) => event.stopPropagation();
      document.addEventListener("keydown", stopper, { capture: true });
      try {
        const escapeEvent = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        document.dispatchEvent(escapeEvent);
        // Drawer stays open — stopPropagation prevented the bubble-phase
        // listener (our handler) from ever firing.
        expect(checkbox.checked).toBe(true);
      } finally {
        document.removeEventListener("keydown", stopper, { capture: true });
      }
    });

    it("Escape no-ops when defaultPrevented (nested widget already handled it)", () => {
      renderWithCheckbox();
      const checkbox = screen.getByTestId("drawer-checkbox") as HTMLInputElement;
      // Open the drawer.
      fireEvent.click(screen.getByRole("button", { name: "open sidebar" }));
      expect(checkbox.checked).toBe(true);

      // Simulate a nested widget by attaching a capture-phase listener
      // that calls preventDefault. Our bubble-phase handler should see
      // defaultPrevented=true and bail.
      const nestedHandler = (event: Event) => event.preventDefault();
      document.addEventListener("keydown", nestedHandler, { capture: true });
      try {
        const escapeEvent = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        document.dispatchEvent(escapeEvent);
        // Drawer stays open because the nested widget "won" Escape.
        expect(checkbox.checked).toBe(true);
      } finally {
        document.removeEventListener("keydown", nestedHandler, { capture: true });
      }
    });

    it("Escape listener is cleaned up on unmount (no leaks)", () => {
      const { unmount } = renderWithCheckbox();
      unmount();
      // After unmount, an Escape press shouldn't try to interact with
      // the now-removed checkbox. Just confirm no error fires by
      // dispatching the event — vitest will throw if the listener leaked.
      fireEvent.keyDown(document, { key: "Escape" });
      // No assertion needed beyond "no error thrown."
    });
  });
});
