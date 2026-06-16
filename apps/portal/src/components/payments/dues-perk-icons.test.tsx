// @vitest-environment jsdom
import { DUES_PERK_ICON_NAMES } from "@playa-os/portal-data/contracts/dues-perks";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DUES_PERK_ICON_COMPONENTS, DuesPerkIcon } from "./dues-perk-icons";

describe("DuesPerkIcon", () => {
  it("has a component for every curated icon name", () => {
    for (const name of DUES_PERK_ICON_NAMES) {
      expect(DUES_PERK_ICON_COMPONENTS[name]).toBeTypeOf("object");
    }
  });

  it("renders a known icon as an svg", () => {
    const { container } = render(<DuesPerkIcon name="ShowerHead" />);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("falls back to an svg for an unknown icon name", () => {
    const { container } = render(<DuesPerkIcon name="NotARealIcon" />);
    expect(container.querySelector("svg")).not.toBeNull();
  });
});
