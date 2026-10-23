import { describe, expect, it } from "vitest";

import {
  contentToFlat,
  getDuesCoverItems,
  getPayDuesPageContent,
  getPayDuesStepStory,
  getPayDuesStory,
  getTierLabelsFromBlok,
  PAY_DUES_BLOCK_NAMES,
  type PayDuesBlok,
  parseLines,
} from "./pay-dues";

function blok(partial: Partial<PayDuesBlok> & { _uid: string }): PayDuesBlok {
  return {
    component: "test",
    ...partial,
  };
}

describe("pay-dues", () => {
  describe("parseLines", () => {
    it("returns empty for nullish or non-string", () => {
      expect(parseLines(undefined)).toEqual([]);
      expect(parseLines(null)).toEqual([]);
      expect(parseLines("")).toEqual([]);
    });

    it("splits trims and drops blanks", () => {
      expect(parseLines(" a \n\n b \n")).toEqual(["a", "b"]);
    });
  });

  describe("getDuesCoverItems", () => {
    it("parses legacy newline string when items not blok array", () => {
      expect(getDuesCoverItems(blok({ _uid: "1", items: "One\nTwo" }))).toEqual([{ title: "One" }, { title: "Two" }]);
    });

    it("returns parsed lines when array lacks blok shape", () => {
      expect(getDuesCoverItems(blok({ _uid: "1", items: [{ title: "x" }] as unknown as PayDuesBlok[] }))).toEqual([]);
    });

    it("maps blok items when first entry has component and _uid", () => {
      expect(
        getDuesCoverItems(
          blok({
            _uid: "cover",
            items: [
              {
                _uid: "i1",
                component: PAY_DUES_BLOCK_NAMES.dues_cover_item,
                title: "  Item ",
                icon: " star ",
              },
              {
                _uid: "i2",
                component: PAY_DUES_BLOCK_NAMES.dues_cover_item,
                title: "",
              },
            ],
          }),
        ),
      ).toEqual([
        { title: "Item", icon: "star", _uid: "i1" },
        { title: "", icon: undefined, _uid: "i2" },
      ]);
    });
  });

  describe("getTierLabelsFromBlok", () => {
    it("returns empty when no tier fields set", () => {
      expect(getTierLabelsFromBlok(blok({ _uid: "1" }))).toEqual({});
    });

    it("extracts string tier fields", () => {
      expect(
        getTierLabelsFromBlok(
          blok({
            _uid: "1",
            tier_base_title: " Base ",
            tier_base_subtitle: " Sub ",
            tier_base_body: " Body ",
          }),
        ),
      ).toEqual({
        base: { title: "Base", subtitle: "Sub", body: "Body" },
      });
    });

    it("extracts plain text from richtext document for body", () => {
      const doc = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Hello " },
              { type: "text", text: "world" },
            ],
          },
        ],
      };
      expect(
        getTierLabelsFromBlok(
          blok({
            _uid: "1",
            tier_standard_body: doc,
          }),
        ),
      ).toEqual({
        standard: { title: undefined, subtitle: undefined, body: "Hello world" },
      });
    });

    it("ignores invalid richtext shapes", () => {
      expect(
        getTierLabelsFromBlok(
          blok({
            _uid: "1",
            tier_patron_body: { type: "doc" },
          }),
        ),
      ).toEqual({});
    });
  });

  describe("contentToFlat", () => {
    it("maps known keys and coerces missing to null", () => {
      expect(contentToFlat({ title: "T" })).toMatchObject({
        title: "T",
        subtitle: null,
        dues_cover_items: null,
      });
    });
  });

  describe("getPayDuesStory / getPayDuesStepStory / getPayDuesPageContent", () => {
    it("getPayDuesStory returns default story with sections", async () => {
      const story = await getPayDuesStory("published");
      expect(story?.content.sections?.length).toBeGreaterThan(0);
      expect(story?.content.sections?.[0]?.component).toBe(PAY_DUES_BLOCK_NAMES.hero);
    });

    it("getPayDuesStepStory returns null", async () => {
      await expect(getPayDuesStepStory(0, "published")).resolves.toBeNull();
    });

    it("getPayDuesPageContent returns null", async () => {
      await expect(getPayDuesPageContent()).resolves.toBeNull();
    });
  });
});
