import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { nl2br } from "./nl2br";

describe("nl2br", () => {
  it("returns a span for each line with <br /> between them", () => {
    const nodes = nl2br("Hello\nWorld");
    const { container } = render(nodes);

    expect(container.textContent).toContain("Hello");
    expect(container.textContent).toContain("World");
    expect(container.querySelectorAll("br").length).toBe(1);
  });

  it("does not render a trailing <br /> after the last line", () => {
    const nodes = nl2br("Only one line");
    const { container } = render(nodes);

    expect(container.textContent).toBe("Only one line");
    expect(container.querySelectorAll("br").length).toBe(0);
  });

  it("handles three lines with two <br /> tags", () => {
    const nodes = nl2br("Line1\nLine2\nLine3");
    const { container } = render(nodes);

    expect(container.querySelectorAll("br").length).toBe(2);
  });
});
