import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Checkbox } from "./Checkbox";

describe("Checkbox (headless)", () => {
  it("renders the label and toggles checked when clicked", () => {
    render(<Checkbox label="Accept terms" name="terms" />);
    const input = screen.getByLabelText("Accept terms") as HTMLInputElement;
    expect(input.checked).toBe(false);
    fireEvent.click(input);
    expect(input.checked).toBe(true);
  });

  it("honors `defaultChecked`", () => {
    render(<Checkbox label="Subscribed" name="subscribed" defaultChecked />);
    const input = screen.getByLabelText("Subscribed") as HTMLInputElement;
    expect(input.checked).toBe(true);
  });

  it("forwards `disabled` to the input", () => {
    // jsdom's `fireEvent.click` bypasses `disabled` (real browsers don't),
    // so the meaningful assertion is that the attribute is forwarded —
    // browsers and a11y tools do the rest.
    render(<Checkbox label="Locked" name="locked" disabled />);
    const input = screen.getByLabelText("Locked") as HTMLInputElement;
    expect(input.disabled).toBe(true);
  });

  it("clicking the wrapping label toggles the checkbox", () => {
    // The wrapper-label strategy is a key contract — confirm the
    // entire row is a hit target, not just the input pixel-square.
    render(<Checkbox label="Click anywhere" name="anywhere" />);
    const input = screen.getByLabelText("Click anywhere") as HTMLInputElement;
    const span = screen.getByText("Click anywhere");
    expect(input.checked).toBe(false);
    fireEvent.click(span);
    expect(input.checked).toBe(true);
  });

  it("merges consumer-provided `aria-describedby` with the internal description id", () => {
    // Without merging, a consumer that wires their own help text via
    // `aria-describedby` would silently drop our auto-wired description
    // association (or, depending on prop order, the reverse). This test
    // pins the merge behavior so a future refactor can't regress it.
    render(
      <>
        <p id="external-help">Read this too.</p>
        <Checkbox
          label="Notify me"
          name="notify"
          description="We will email you on updates."
          aria-describedby="external-help"
        />
      </>,
    );
    const input = screen.getByLabelText("Notify me") as HTMLInputElement;
    const describedBy = input.getAttribute("aria-describedby") ?? "";
    expect(describedBy.split(" ")).toContain("external-help");
    // The internal id is also still in the list (auto-derived from the input id).
    expect(describedBy.split(" ").length).toBeGreaterThan(1);
  });

  it("renders description and links it via aria-describedby", () => {
    render(<Checkbox label="Notify me" name="notify" description="We will email you on updates." />);
    const input = screen.getByLabelText("Notify me") as HTMLInputElement;
    const describedById = input.getAttribute("aria-describedby");
    expect(describedById).toBeTruthy();
    const description = document.getElementById(describedById!);
    expect(description?.textContent).toBe("We will email you on updates.");
  });

  it("auto-generates unique ids when none provided (multiple instances on a page)", () => {
    render(
      <>
        <Checkbox label="One" name="one" />
        <Checkbox label="Two" name="two" />
      </>,
    );
    const a = screen.getByLabelText("One") as HTMLInputElement;
    const b = screen.getByLabelText("Two") as HTMLInputElement;
    expect(a.id).toBeTruthy();
    expect(b.id).toBeTruthy();
    expect(a.id).not.toBe(b.id);
  });

  it("accepts and forwards a custom id", () => {
    render(<Checkbox label="Custom" name="custom" id="my-checkbox" />);
    const input = screen.getByLabelText("Custom") as HTMLInputElement;
    expect(input.id).toBe("my-checkbox");
  });
});
