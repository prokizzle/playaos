import { describe, expect, it } from "vitest";

import { parseWaiverContent, type WaiverContent } from "./types";

describe("parseWaiverContent", () => {
  it("parses valid waiver content", () => {
    const content: WaiverContent = {
      title: "Liability Waiver",
      sections: [
        { id: "s1", heading: "Assumption of Risk", body: "I acknowledge...", required: true },
        { id: "s2", heading: "Photo Release", body: "I grant permission...", required: false },
      ],
      effectiveDate: "2026-08-01",
      orgFields: { campName: "WaffleCamp", eventYear: 2026 },
    };

    const result = parseWaiverContent(content);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.sections).toHaveLength(2);
      expect(result.data.title).toBe("Liability Waiver");
    }
  });

  it("rejects waiver with no sections", () => {
    const result = parseWaiverContent({ title: "Empty", sections: [], effectiveDate: "2026-01-01" });
    expect(result.success).toBe(false);
  });

  it("rejects waiver with missing section id", () => {
    const result = parseWaiverContent({
      title: "Bad",
      sections: [{ heading: "No ID", body: "text", required: true }],
      effectiveDate: "2026-01-01",
    });
    expect(result.success).toBe(false);
  });
});
