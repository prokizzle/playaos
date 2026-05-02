import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Textarea } from "./Textarea";

describe("Textarea (headless)", () => {
  it("renders a `<textarea>` element with the given id (Field-wiring contract)", () => {
    render(<Textarea id="notes" name="notes" aria-label="Notes" />);
    const el = screen.getByLabelText("Notes");
    expect(el.tagName).toBe("TEXTAREA");
    expect(el.id).toBe("notes");
  });

  it("forwards `rows` as the native HTML attribute", () => {
    render(<Textarea id="r" rows={5} aria-label="r" />);
    const el = screen.getByLabelText("r") as HTMLTextAreaElement;
    expect(el.rows).toBe(5);
  });

  it("forwards `disabled` to the textarea", () => {
    render(<Textarea id="d" disabled aria-label="d" />);
    const el = screen.getByLabelText("d") as HTMLTextAreaElement;
    expect(el.disabled).toBe(true);
  });

  it("honors `defaultValue`", () => {
    render(<Textarea id="dv" defaultValue="initial text" aria-label="dv" />);
    const el = screen.getByLabelText("dv") as HTMLTextAreaElement;
    expect(el.value).toBe("initial text");
  });

  it("forwards typed input via onChange", () => {
    // Use a spy so the test fails if `onChange` is never invoked (a broken
    // `{...rest}` spread would silently drop the prop). Assertions inside
    // a callback would pass vacuously when the callback doesn't fire.
    const onChange = vi.fn();
    render(<Textarea id="oc" onChange={onChange} aria-label="oc" />);
    const el = screen.getByLabelText("oc") as HTMLTextAreaElement;
    fireEvent.change(el, { target: { value: "typed" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe("typed");
  });

  it("ignores `textareaSize` and `bordered` hint props at the headless layer", () => {
    // Hint props are styling concerns for downstream layers; the headless
    // layer should accept them without complaint and not pass them as
    // unknown DOM attributes.
    render(<Textarea id="hint" textareaSize="lg" bordered={false} aria-label="hint" />);
    const el = screen.getByLabelText("hint") as HTMLTextAreaElement;
    expect(el.hasAttribute("textareasize")).toBe(false);
    expect(el.hasAttribute("bordered")).toBe(false);
  });
});
