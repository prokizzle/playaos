import { describe, expect, it } from "vitest";

import { buttonPress, cardHover, scaleIn, slideUp, staggerContainer, staggerItem } from "./variants";

describe("motion variants (PLA-156)", () => {
  it("exports the named variant classes the ticket cites", () => {
    expect(staggerContainer).toBe("stagger-container");
    expect(staggerItem).toBe("stagger-item");
    expect(cardHover).toContain("hover:-translate-y-0.5");
    expect(scaleIn).toContain("zoom-in-95");
    expect(slideUp).toContain("slide-in-from-bottom-2");
    expect(buttonPress).toContain("active:scale-[0.98]");
  });

  it("disables transform on reduced motion for hover and press", () => {
    expect(cardHover).toContain("motion-reduce:hover:translate-y-0");
    expect(buttonPress).toContain("motion-reduce:active:scale-100");
  });
});
