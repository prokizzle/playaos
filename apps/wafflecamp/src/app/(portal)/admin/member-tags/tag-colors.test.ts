import { describe, expect, it } from "vitest";

import { normalizeTagColor, TAG_COLORS } from "./tag-colors";

describe("normalizeTagColor", () => {
  it("preserves allowed values", () => {
    for (const c of TAG_COLORS) {
      expect(normalizeTagColor(c)).toBe(c);
    }
  });

  it("falls back for invalid or missing input", () => {
    expect(normalizeTagColor("attack")).toBe("neutral");
    expect(normalizeTagColor("")).toBe("neutral");
    expect(normalizeTagColor(null)).toBe("neutral");
    expect(normalizeTagColor(12)).toBe("neutral");
  });
});
