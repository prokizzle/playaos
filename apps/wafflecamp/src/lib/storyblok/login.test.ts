import { describe, expect, it } from "vitest";

import { getLoginStory, LOGIN_DEFAULTS, type LoginBlok, resolveLoginContent } from "./login";

function blok(partial: Partial<LoginBlok> & { _uid: string }): LoginBlok {
  return {
    component: "login_hero",
    ...partial,
  };
}

describe("login", () => {
  describe("getLoginStory", () => {
    it("returns null", async () => {
      await expect(getLoginStory("published")).resolves.toBeNull();
    });
  });

  describe("resolveLoginContent", () => {
    const d = LOGIN_DEFAULTS.hero;

    it("clones defaults when blok missing", () => {
      expect(resolveLoginContent(null)).toEqual({ ...d });
      expect(resolveLoginContent(undefined)).toEqual({ ...d });
    });

    it("overrides fields when blok provides non-empty strings", () => {
      const result = resolveLoginContent(
        blok({
          _uid: "1",
          brand_title: " Custom ",
          apple_note: "note",
        }),
      );
      expect(result.brand_title).toBe("Custom");
      expect(result.apple_note).toBe("note");
      expect(result.brand_heading).toBe(d.brand_heading);
    });

    it("uses fallback for whitespace-only overrides", () => {
      const result = resolveLoginContent(
        blok({
          _uid: "1",
          brand_title: "   ",
          magic_link_button: "\t",
        }),
      );
      expect(result.brand_title).toBe(d.brand_title);
      expect(result.magic_link_button).toBe(d.magic_link_button);
    });
  });
});
