import { describe, expect, it } from "vitest";

import { interpolateWaiverContent, interpolateWaiverString } from "./interpolate";

const VARS = { campName: "Camp Waffle", eventYear: 2026 };

describe("interpolateWaiverString", () => {
  it("replaces both placeholders, including repeats and inner whitespace", () => {
    expect(
      interpolateWaiverString("Welcome to {{campName}} at Burning Man {{ eventYear }} — {{campName}}!", VARS),
    ).toBe("Welcome to Camp Waffle at Burning Man 2026 — Camp Waffle!");
  });

  it("leaves text without placeholders unchanged and ignores unknown tokens", () => {
    expect(interpolateWaiverString("No placeholders {{unknown}} here", VARS)).toBe("No placeholders {{unknown}} here");
  });
});

describe("interpolateWaiverContent", () => {
  it("interpolates title and every section heading/body, preserving other fields", () => {
    const content = {
      title: "Liability Waiver — {{campName}} {{eventYear}}",
      effectiveDate: "2026-08-01",
      orgFields: { campName: "", eventYear: undefined },
      sections: [
        {
          id: "s1",
          heading: "Risk — {{campName}}",
          body: "I participate in {{campName}} at {{eventYear}}.",
          required: true,
        },
      ],
    };
    const result = interpolateWaiverContent(content, VARS);
    expect(result.title).toBe("Liability Waiver — Camp Waffle 2026");
    expect(result.sections[0]?.heading).toBe("Risk — Camp Waffle");
    expect(result.sections[0]?.body).toBe("I participate in Camp Waffle at 2026.");
    // Untouched fields pass through.
    expect(result.effectiveDate).toBe("2026-08-01");
    expect(result.sections[0]?.required).toBe(true);
    // Input is not mutated.
    expect(content.title).toBe("Liability Waiver — {{campName}} {{eventYear}}");
  });
});
