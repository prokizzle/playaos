import { describe, expect, it } from "vitest";

import { type AdminMeetingView, summarizeMeetings } from "./load-meetings";

function meeting(overrides: Partial<AdminMeetingView> = {}): AdminMeetingView {
  return {
    id: "m-1",
    title: "All-Hands",
    description: null,
    isMandatory: false,
    targetGroup: "all_members",
    date_options: [],
    ...overrides,
  };
}

describe("summarizeMeetings", () => {
  it("counts meetings, mandatory meetings, and RSVPs across date options", () => {
    expect(
      summarizeMeetings([
        meeting({
          isMandatory: true,
          date_options: [
            {
              id: "d-1",
              starts_at: "2026-08-25T09:00:00Z",
              ends_at: null,
              location: null,
              rsvps: [
                { id: "r-1", user: { id: "u-1", name: "Ada" } },
                { id: "r-2", user: { id: "u-2", name: "Ben" } },
              ],
            },
          ],
        }),
        meeting({ id: "m-2", title: "Optional" }),
      ]),
    ).toEqual({ totalMeetings: 2, mandatoryCount: 1, totalRsvps: 2 });
  });
});
