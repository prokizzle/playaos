import { describe, expect, it } from "vitest";

import {
  CAMP_YEAR_EVENT_PARAM,
  encodeCampYearEventOutcomes,
  parseCampYearEventParam,
  withCampYearEventParam,
} from "./camp-year-event-param";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const adopted = {
  year: 2026,
  event: { eventId: EVENT_ID, link: "adopted" as const, publication: null, blocker: null },
};
const ambiguous = {
  year: 2027,
  event: { eventId: null, link: "ambiguous" as const, publication: null, blocker: "camp_year_event_ambiguous" },
};

describe("camp-year event param", () => {
  it("round-trips the outcomes that produce a notice", () => {
    const value = encodeCampYearEventOutcomes([adopted, ambiguous, { year: 2028, event: null }]);
    expect(value).toBe(`2026.adopted.-.-.${EVENT_ID},2027.ambiguous.-.camp_year_event_ambiguous.-`);
    expect(parseCampYearEventParam(value)).toEqual([adopted, ambiguous]);
  });

  it("round-trips why a started year stayed in planning", () => {
    const outcome = { ...adopted, activationBlocker: "import_unverified" as const };
    const value = encodeCampYearEventOutcomes([outcome]);
    expect(value).toBe(`2026.adopted.-.-.${EVENT_ID}.import_unverified`);
    expect(parseCampYearEventParam(value)).toEqual([outcome]);
  });

  it("leaves the path alone when nothing needs saying", () => {
    expect(encodeCampYearEventOutcomes([{ year: 2026, event: null }])).toBeNull();
    expect(withCampYearEventParam("/admin/bookkeeping", [{ year: 2026, event: null }])).toBe("/admin/bookkeeping");
  });

  it("puts the value in its own query parameter", () => {
    const url = new URL(withCampYearEventParam("/admin/bookkeeping", [adopted]), "https://camp.test");
    expect(url.pathname).toBe("/admin/bookkeeping");
    expect(parseCampYearEventParam(url.searchParams.get(CAMP_YEAR_EVENT_PARAM))).toEqual([adopted]);
  });

  it.each([
    ["an empty value", ""],
    ["a missing field", "2026.adopted.-.-"],
    ["an unknown activation blocker", `2026.adopted.-.-.${EVENT_ID}.x`],
    ["an extra field", `2026.adopted.-.-.${EVENT_ID}.import_unverified.x`],
    ["an unknown link", `2026.stolen.-.-.${EVENT_ID}`],
    ["an unknown publication", `2026.adopted.live.-.${EVENT_ID}`],
    ["a non-uuid event id", "2026.adopted.-.-.javascript:alert(1)"],
    ["free text as a blocker", `2026.blocked.-.<b>hi</b>.${EVENT_ID}`],
    ["a non-year", `20x6.adopted.-.-.${EVENT_ID}`],
    ["one bad part among good ones", `2026.adopted.-.-.${EVENT_ID},nope`],
    ["too many parts", Array.from({ length: 5 }, () => `2026.adopted.-.-.${EVENT_ID}`).join(",")],
  ])("yields nothing for %s", (_label, value) => {
    expect(parseCampYearEventParam(value)).toEqual([]);
  });
});
