import { describe, expect, it } from "vitest";

import { BLANK_DRAFT, canPublishDraft, draftLabel, selectedTemplateName, toolCallArgs } from "./waiver-chat-selectors";
import type { TemplateSummary } from "./waiver-chat-types";

const templates: TemplateSummary[] = [
  {
    slug: "standard",
    name: "Standard",
    description: "d",
    category: "liability",
    content: { title: "t", sections: [{ id: "s1", heading: "h", body: "b", required: true }] },
  },
];

describe("selectedTemplateName", () => {
  it("returns null when no slug is selected", () => {
    expect(selectedTemplateName(templates, null)).toBeNull();
  });

  it("returns null when the slug is not found", () => {
    expect(selectedTemplateName(templates, "missing")).toBeNull();
  });

  it("returns the matching template name", () => {
    expect(selectedTemplateName(templates, "standard")).toBe("Standard");
  });
});

describe("draftLabel", () => {
  it("falls back to 'a blank waiver' when no name", () => {
    expect(draftLabel(null)).toBe("a blank waiver");
  });

  it("uses the template name when present", () => {
    expect(draftLabel("Standard")).toBe("Standard");
  });
});

describe("canPublishDraft", () => {
  it("is false for a null draft", () => {
    expect(canPublishDraft(null)).toBe(false);
  });

  it("is false for a blank title", () => {
    expect(canPublishDraft({ title: "   ", sections: BLANK_DRAFT.sections })).toBe(false);
  });

  it("is false with no sections", () => {
    expect(canPublishDraft({ title: "T", sections: [] })).toBe(false);
  });

  it("is true with a title and at least one section", () => {
    expect(canPublishDraft(BLANK_DRAFT)).toBe(true);
  });
});

describe("toolCallArgs", () => {
  it("returns the args record when present", () => {
    expect(toolCallArgs({ args: { heading: "x" } })).toEqual({ heading: "x" });
  });

  it("returns an empty object when args is absent", () => {
    expect(toolCallArgs({})).toEqual({});
  });
});
