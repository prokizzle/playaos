import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { describe, expect, it } from "vitest";

import { applyToolCallToDraft } from "./waiver-chat-reducer";

const BASE: WaiverContent = {
  title: "Waiver",
  sections: [
    { id: "a", heading: "A", body: "body a", required: true },
    { id: "b", heading: "B", body: "body b", required: false },
  ],
};

describe("applyToolCallToDraft", () => {
  it("returns null when there is no draft", () => {
    expect(applyToolCallToDraft(null, "setTitle", { title: "x" })).toBeNull();
  });

  it("returns the draft unchanged for an unknown tool", () => {
    expect(applyToolCallToDraft(BASE, "noSuchTool", {})).toBe(BASE);
  });

  it("setTitle replaces the title", () => {
    const next = applyToolCallToDraft(BASE, "setTitle", { title: "New Title" });
    expect(next?.title).toBe("New Title");
    expect(next?.sections).toBe(BASE.sections);
  });

  it("addSection appends when no afterSectionId is given", () => {
    const next = applyToolCallToDraft(BASE, "addSection", { heading: "C", body: "body c" });
    expect(next?.sections).toHaveLength(3);
    const added = next?.sections.at(-1);
    expect(added?.heading).toBe("C");
    expect(added?.required).toBe(true);
  });

  it("addSection defaults required to true and accepts an explicit false", () => {
    const next = applyToolCallToDraft(BASE, "addSection", { heading: "C", body: "c", required: false });
    expect(next?.sections.at(-1)?.required).toBe(false);
  });

  it("addSection inserts after a matching afterSectionId", () => {
    const next = applyToolCallToDraft(BASE, "addSection", { heading: "C", body: "c", afterSectionId: "a" });
    expect(next?.sections.map((s) => s.heading)).toEqual(["A", "C", "B"]);
  });

  it("addSection appends when afterSectionId does not match", () => {
    const next = applyToolCallToDraft(BASE, "addSection", { heading: "C", body: "c", afterSectionId: "missing" });
    expect(next?.sections.map((s) => s.heading)).toEqual(["A", "B", "C"]);
  });

  it("updateSection patches only the matching section and keeps other fields", () => {
    const next = applyToolCallToDraft(BASE, "updateSection", { sectionId: "b", heading: "B2" });
    const updated = next?.sections.find((s) => s.id === "b");
    expect(updated?.heading).toBe("B2");
    expect(updated?.body).toBe("body b");
    expect(updated?.required).toBe(false);
    expect(next?.sections.find((s) => s.id === "a")).toEqual(BASE.sections[0]);
  });

  it("removeSection drops the matching section", () => {
    const next = applyToolCallToDraft(BASE, "removeSection", { sectionId: "a" });
    expect(next?.sections.map((s) => s.id)).toEqual(["b"]);
  });

  it("does not mutate the input draft", () => {
    applyToolCallToDraft(BASE, "removeSection", { sectionId: "a" });
    expect(BASE.sections).toHaveLength(2);
  });
});

describe("invalid AI edits", () => {
  it("rejects a missing target rather than claiming success", () => {
    expect(() => applyToolCallToDraft(BASE, "updateSection", { sectionId: "missing", body: "New" })).toThrow(
      "Section not found",
    );
  });
  it("rejects malformed additions before corrupting the draft", () => {
    expect(() => applyToolCallToDraft(BASE, "addSection", {})).toThrow();
  });
});
