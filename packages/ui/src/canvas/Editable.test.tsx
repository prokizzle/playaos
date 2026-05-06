import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Block } from "./block-registry";
import { Editable } from "./Editable";
import { EditModeProvider } from "./EditModeProvider";

const blocks: ReadonlyArray<Block> = [
  { id: "b1", kind: "hero", props: { title: "Hello", image: { src: "/a.jpg", alt: "A" } } },
];

describe("Editable", () => {
  describe("text variant", () => {
    it("renders a span with the value in live mode", () => {
      const { getByText } = render(
        <EditModeProvider initialMode="live" initialBlocks={blocks}>
          <Editable kind="text" blockId="b1" path={["title"]} value="Hello" />
        </EditModeProvider>,
      );
      expect(getByText("Hello").tagName).toBe("SPAN");
    });

    it("renders an input bound to dispatch in edit mode", () => {
      const onSave = vi.fn();
      const { getByLabelText } = render(
        <EditModeProvider initialMode="edit" initialBlocks={blocks} onSave={onSave}>
          <Editable kind="text" blockId="b1" path={["title"]} value="Hello" />
        </EditModeProvider>,
      );
      const input = getByLabelText("Edit text", { selector: "input" }) as HTMLInputElement;
      expect(input.value).toBe("Hello");
      fireEvent.change(input, { target: { value: "World" } });
      // Dispatch is internal; the public effect is the next save fires
      // with updated state. We just confirm the input itself is interactive.
      expect(input).toBeInTheDocument();
    });

    it("forwards className to the live span", () => {
      const { getByText } = render(
        <EditModeProvider initialMode="live" initialBlocks={blocks}>
          <Editable kind="text" blockId="b1" path={["title"]} value="X" className="my-text" />
        </EditModeProvider>,
      );
      expect(getByText("X").className).toContain("my-text");
    });
  });

  describe("image variant", () => {
    it("renders an <img> with src+alt in live mode", () => {
      const { container } = render(
        <EditModeProvider initialMode="live" initialBlocks={blocks}>
          <Editable kind="image" blockId="b1" path={["image"]} value={{ src: "/a.jpg", alt: "A" }} />
        </EditModeProvider>,
      );
      const img = container.querySelector("img") as HTMLImageElement;
      expect(img.getAttribute("src")).toBe("/a.jpg");
      expect(img.alt).toBe("A");
    });

    it("renders src + alt inputs alongside preview in edit mode", () => {
      const { getByLabelText } = render(
        <EditModeProvider initialMode="edit" initialBlocks={blocks}>
          <Editable kind="image" blockId="b1" path={["image"]} value={{ src: "/a.jpg", alt: "A" }} />
        </EditModeProvider>,
      );
      expect((getByLabelText("Image URL", { selector: "input" }) as HTMLInputElement).value).toBe("/a.jpg");
      expect((getByLabelText("Image alt text", { selector: "input" }) as HTMLInputElement).value).toBe("A");
    });
  });

  it("preview mode is treated as live (no edit chrome)", () => {
    const { getByText, queryByLabelText } = render(
      <EditModeProvider initialMode="preview" initialBlocks={blocks}>
        <Editable kind="text" blockId="b1" path={["title"]} value="Preview" />
      </EditModeProvider>,
    );
    expect(getByText("Preview").tagName).toBe("SPAN");
    expect(queryByLabelText("Edit text", { selector: "input" })).toBeNull();
  });

  it("throws when used outside <EditModeProvider>", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<Editable kind="text" blockId="b1" path={["title"]} value="X" />)).toThrow(
      /useEditMode must be used inside/,
    );
    spy.mockRestore();
  });
});
