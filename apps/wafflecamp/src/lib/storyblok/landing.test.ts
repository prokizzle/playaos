import { describe, expect, it } from "vitest";

import { blokText, getLandingStory, type LandingBlok } from "./landing";

function blok(partial: Partial<LandingBlok> & { _uid: string }): LandingBlok {
  return {
    component: "landing_hero",
    ...partial,
  };
}

describe("landing", () => {
  describe("getLandingStory", () => {
    it("returns null", async () => {
      await expect(getLandingStory("draft")).resolves.toBeNull();
    });
  });

  describe("blokText", () => {
    it("returns trimmed string when present", () => {
      expect(blokText(blok({ _uid: "1", subtitle: "  X  " }), "subtitle", "fb")).toBe("X");
    });

    it("returns fallback otherwise", () => {
      expect(blokText(blok({ _uid: "1" }), "subtitle", "fb")).toBe("fb");
      expect(blokText(blok({ _uid: "1", subtitle: "  " }), "subtitle", "fb")).toBe("fb");
    });
  });
});
