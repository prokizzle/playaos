import { describe, expect, it } from "vitest";

import { selectNeedsAttentionTiles } from "./needs-attention-tiles";

describe("selectNeedsAttentionTiles", () => {
  it("returns empty when nothing needs attention", () => {
    expect(
      selectNeedsAttentionTiles({ hasPaidDues: true, unsignedDocsCount: 0, mandatoryWithoutRsvpCount: 0 }),
    ).toEqual([]);
  });

  it("flags unpaid dues", () => {
    const tiles = selectNeedsAttentionTiles({
      hasPaidDues: false,
      unsignedDocsCount: 0,
      mandatoryWithoutRsvpCount: 0,
    });
    expect(tiles).toHaveLength(1);
    expect(tiles[0].href).toBe("/member/pay-dues");
    expect(tiles[0].iconColor).toBe("error");
  });

  it("pluralizes document count", () => {
    expect(
      selectNeedsAttentionTiles({ hasPaidDues: true, unsignedDocsCount: 1, mandatoryWithoutRsvpCount: 0 })[0].title,
    ).toBe("1 document needs signing");
    expect(
      selectNeedsAttentionTiles({ hasPaidDues: true, unsignedDocsCount: 3, mandatoryWithoutRsvpCount: 0 })[0].title,
    ).toBe("3 documents need signing");
  });

  it("pluralizes meeting count", () => {
    expect(
      selectNeedsAttentionTiles({ hasPaidDues: true, unsignedDocsCount: 0, mandatoryWithoutRsvpCount: 1 })[0].title,
    ).toBe("1 meeting needs RSVP");
    expect(
      selectNeedsAttentionTiles({ hasPaidDues: true, unsignedDocsCount: 0, mandatoryWithoutRsvpCount: 2 })[0].title,
    ).toBe("2 meetings need RSVP");
  });

  it("preserves stable order: dues, docs, meetings", () => {
    const tiles = selectNeedsAttentionTiles({
      hasPaidDues: false,
      unsignedDocsCount: 2,
      mandatoryWithoutRsvpCount: 1,
    });
    expect(tiles.map((t) => t.href)).toEqual(["/member/pay-dues", "/member/documents", "/member/meetings"]);
  });
});
