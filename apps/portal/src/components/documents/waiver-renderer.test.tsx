// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WaiverRenderer } from "./waiver-renderer";

describe("WaiverRenderer contract formats", () => {
  it("renders marked HTML with unsafe content removed after interpolation", () => {
    const { container } = render(
      <WaiverRenderer
        content={{
          title: "Contract",
          sections: [
            {
              id: "s",
              heading: "Terms",
              body: "<strong>{{campName}}</strong><script>alert(1)</script><img src=x onerror=alert(1)>",
              required: true,
              format: "html",
            },
          ],
        }}
        vars={{ campName: "Camp", eventYear: 2027 }}
      />,
    );
    expect(screen.getByText("Camp").tagName).toBe("STRONG");
    expect(container.querySelector("script, img")).toBeNull();
  });

  it("keeps unmarked sections literal for existing waivers", () => {
    const { container } = render(
      <WaiverRenderer
        content={{
          title: "Contract",
          sections: [{ id: "s", heading: "Terms", body: "<strong>Literal</strong>", required: true }],
        }}
      />,
    );
    expect(screen.getByText("<strong>Literal</strong>")).toBeTruthy();
    expect(container.querySelector("strong")).toBeNull();
  });
});
