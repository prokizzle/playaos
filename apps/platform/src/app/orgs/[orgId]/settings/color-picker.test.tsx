import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ColorPicker } from "./color-picker";

describe("ColorPicker", () => {
  it("shows the current value", () => {
    render(<ColorPicker value="#ff0000" onChange={vi.fn()} id="color" />);
    expect(screen.getByText(/#ff0000/i)).toBeInTheDocument();
  });

  it("opens the popover when the trigger is clicked", () => {
    render(<ColorPicker value="#ff0000" onChange={vi.fn()} id="color" />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button"));
    // react-colorful's HexColorInput is an <input> (textbox)
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("exposes dialog a11y attributes on the trigger and popover", () => {
    render(<ColorPicker value="#ff0000" onChange={vi.fn()} id="color" />);
    const trigger = screen.getByRole("button", { name: /choose color/i });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("dialog", { name: /color picker/i })).toBeInTheDocument();
  });

  it("calls onChange when typing a hex into the hex input", () => {
    const onChange = vi.fn();
    render(<ColorPicker value="#ff0000" onChange={onChange} id="color" />);
    fireEvent.click(screen.getByRole("button"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "00ff00" } });
    // `prefixed` makes HexColorInput emit a leading "#", keeping the value server-validatable.
    expect(onChange).toHaveBeenCalledWith("#00ff00");
  });

  it("does not throw on render with an empty value", () => {
    expect(() => render(<ColorPicker value="" onChange={vi.fn()} id="color" />)).not.toThrow();
  });

  it("does not throw on render with an invalid value", () => {
    expect(() => render(<ColorPicker value="not-a-color" onChange={vi.fn()} id="color" />)).not.toThrow();
  });

  it("closes the popover on outside click", () => {
    render(
      <div>
        <button type="button" data-testid="outside">
          outside
        </button>
        <ColorPicker value="#ff0000" onChange={vi.fn()} id="color" />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: /choose color/i }));
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByTestId("outside"));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("closes the popover on Escape", () => {
    render(<ColorPicker value="#ff0000" onChange={vi.fn()} id="color" />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});
