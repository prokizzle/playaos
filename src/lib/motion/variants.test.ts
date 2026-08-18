import { describe, expect, it } from "vitest";

import { buttonPress, cardHover, scaleIn, slideUp, staggerContainer, staggerItem } from "./variants";

describe("src/lib/motion/variants", () => {
  it("re-exports the PLA-156 variant names from the kit", () => {
    expect(staggerContainer).toBe("stagger-container");
    expect(staggerItem).toBe("stagger-item");
    expect(cardHover).toContain("hover:-translate-y-0.5");
    expect(scaleIn).toContain("zoom-in-95");
    expect(slideUp).toContain("slide-in-from-bottom-2");
    expect(buttonPress).toContain("active:scale-[0.98]");
  });
});
