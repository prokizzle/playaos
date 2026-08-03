import { describe, expect, it } from "vitest";

import { EMPTY_TIPTAP_DOC, toTiptapJSON } from "./tiptap-content";

describe("toTiptapJSON", () => {
  it("returns the shared empty doc for null and undefined", () => {
    expect(toTiptapJSON(null)).toBe(EMPTY_TIPTAP_DOC);
    expect(toTiptapJSON(undefined)).toBe(EMPTY_TIPTAP_DOC);
  });

  it("returns the empty doc for non-object JSON (arrays, strings, numbers)", () => {
    expect(toTiptapJSON([])).toEqual(EMPTY_TIPTAP_DOC);
    expect(toTiptapJSON("legacy html")).toEqual(EMPTY_TIPTAP_DOC);
    expect(toTiptapJSON(0)).toEqual(EMPTY_TIPTAP_DOC);
  });

  it("passes through a plain object document from the DB or form", () => {
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] };
    expect(toTiptapJSON(doc)).toBe(doc);
  });
});
