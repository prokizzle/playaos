import { describe, expect, it } from "vitest";

import { usableArt, usableEvents } from "./playa-rows";

describe("usableArt", () => {
  it("drops nil and nameless rows so localeCompare cannot throw", () => {
    const ok = {
      uid: "a1",
      year: 2026,
      name: "Temple",
      artist: null,
      hometown: null,
      description: null,
      location: null,
      locationString: null,
      images: [],
      url: null,
    };
    const out = usableArt([null, undefined, { ...ok, name: undefined as unknown as string }, ok]);
    expect(out).toEqual([ok]);
    expect(() => [...out].sort((a, b) => a.name.localeCompare(b.name))).not.toThrow();
  });
});

describe("usableEvents", () => {
  it("drops nil, untitled, and missing occurrenceSet rows so sort cannot throw", () => {
    const ok = {
      uid: "e1",
      year: 2026,
      title: "Sunrise",
      description: null,
      eventType: null,
      occurrenceSet: [{ start_time: "2026-08-30T06:00:00Z", end_time: "2026-08-30T07:00:00Z" }],
      allDay: false,
      otherLocation: null,
      url: null,
      hostedByCampName: null,
      locatedAtArtName: null,
    };
    const out = usableEvents([
      null,
      undefined,
      { ...ok, title: undefined as unknown as string },
      { ...ok, occurrenceSet: undefined as unknown as [] },
      ok,
    ]);
    expect(out).toEqual([ok]);
    expect(() =>
      [...out].sort((a, b) =>
        (a.occurrenceSet[0]?.start_time || "").localeCompare(b.occurrenceSet[0]?.start_time || ""),
      ),
    ).not.toThrow();
  });
});
