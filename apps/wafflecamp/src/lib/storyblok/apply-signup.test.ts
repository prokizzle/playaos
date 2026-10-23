import { describe, expect, it } from "vitest";

import {
  APPLY_SIGNUP_DEFAULTS,
  type ApplySignupBlok,
  blokText,
  getAmenities,
  getApplySignupStory,
  getEvents,
  getPerks,
  getShifts,
  getTiers,
} from "./apply-signup";

function blok(partial: Partial<ApplySignupBlok> & { _uid: string }): ApplySignupBlok {
  return {
    component: "test",
    ...partial,
  };
}

describe("apply-signup", () => {
  describe("getApplySignupStory", () => {
    it("returns null (hardcoded no fetch)", async () => {
      await expect(getApplySignupStory("published")).resolves.toBeNull();
      await expect(getApplySignupStory("draft")).resolves.toBeNull();
    });
  });

  describe("getPerks", () => {
    it("uses defaults when perks missing or invalid", () => {
      expect(getPerks(blok({ _uid: "1" }))).toEqual(APPLY_SIGNUP_DEFAULTS.perks.items);
      expect(getPerks(blok({ _uid: "1", perks: [] }))).toEqual(APPLY_SIGNUP_DEFAULTS.perks.items);
      expect(getPerks(blok({ _uid: "1", perks: [{} as ApplySignupBlok] }))).toEqual(APPLY_SIGNUP_DEFAULTS.perks.items);
    });

    it("maps nested perk bloks and trims text", () => {
      const perks = getPerks(
        blok({
          _uid: "root",
          perks: [
            { _uid: "a", component: "apply_signup_perk_item", text: "  One  " },
            { _uid: "b", component: "apply_signup_perk_item", text: "" },
          ],
        }),
      );
      expect(perks).toEqual([
        { text: "One", _uid: "a" },
        { text: "", _uid: "b" },
      ]);
    });
  });

  describe("getEvents", () => {
    it("falls back to defaults for invalid events array", () => {
      expect(getEvents(blok({ _uid: "1", events: "bad" as unknown as ApplySignupBlok[] }))).toEqual(
        APPLY_SIGNUP_DEFAULTS.camp_info.events,
      );
    });

    it("maps event fields", () => {
      const events = getEvents(
        blok({
          _uid: "r",
          events: [
            {
              _uid: "e1",
              component: "apply_signup_event",
              name: " Build ",
              day: " Mon ",
              description: " desc ",
            },
          ],
        }),
      );
      expect(events).toEqual([{ name: "Build", day: "Mon", description: "desc", _uid: "e1" }]);
    });
  });

  describe("getShifts", () => {
    it("maps shift entries", () => {
      const shifts = getShifts(
        blok({
          _uid: "r",
          shifts: [
            {
              _uid: "s1",
              component: "apply_signup_shift",
              name: "Gate",
              duration: "4h",
              description: "Help",
            },
          ],
        }),
      );
      expect(shifts).toEqual([{ name: "Gate", duration: "4h", description: "Help", _uid: "s1" }]);
    });
  });

  describe("getAmenities", () => {
    it("defaults icon to trophy when missing", () => {
      const amenities = getAmenities(
        blok({
          _uid: "r",
          amenities: [{ _uid: "a1", component: "apply_signup_amenity", name: "Shade" }],
        }),
      );
      expect(amenities).toEqual([{ name: "Shade", icon: "trophy", _uid: "a1" }]);
    });

    it("trims custom icon", () => {
      expect(
        getAmenities(
          blok({
            _uid: "r",
            amenities: [
              {
                _uid: "a1",
                component: "apply_signup_amenity",
                name: "Water",
                icon: "  droplet  ",
              },
            ],
          }),
        ),
      ).toEqual([{ name: "Water", icon: "droplet", _uid: "a1" }]);
    });
  });

  describe("getTiers", () => {
    it("maps tier fields with defaults for missing strings", () => {
      expect(
        getTiers(
          blok({
            _uid: "r",
            tiers: [{ _uid: "t1", component: "apply_signup_tier" }],
          }),
        ),
      ).toEqual([{ name: "", amount: "", guideline: "", _uid: "t1" }]);
    });
  });

  describe("blokText", () => {
    it("returns trimmed string when non-empty", () => {
      expect(blokText(blok({ _uid: "1", title: "  Hi  " }), "title", "fallback")).toBe("Hi");
    });

    it("returns fallback for missing, empty, or non-string", () => {
      expect(blokText(blok({ _uid: "1" }), "title", "fallback")).toBe("fallback");
      expect(blokText(blok({ _uid: "1", title: "   " }), "title", "fallback")).toBe("fallback");
      expect(blokText(blok({ _uid: "1", title: 42 as unknown as string }), "title", "fallback")).toBe("fallback");
    });
  });
});
