import { describe, expect, it } from "vitest";

import { createEventsDemoFixture, fixtureUuid } from "./events-demo-fixture";

describe("canonical sales demo fixture", () => {
  it("keeps scenario identity stable while moving dates from the anchor", () => {
    const first = createEventsDemoFixture("2026-11-01");
    const second = createEventsDemoFixture("2027-04-01");

    expect(fixtureUuid("harbor-arts-weekend")).toBe(fixtureUuid("harbor-arts-weekend"));
    expect(first.events.find((event) => event.key === "harbor-arts-weekend")?.startDate).toBe("2026-12-01");
    expect(second.events.find((event) => event.key === "harbor-arts-weekend")?.startDate).toBe("2027-05-01");
  });

  it("matches the two-event Harbor story and three-event Camp Ember story", () => {
    const fixture = createEventsDemoFixture("2026-11-01");
    const [arts, volunteerDay] = fixture.events;
    const campEvents = fixture.events.filter((event) => event.orgKey === "camp-ember");

    expect(arts?.participantKeys).toHaveLength(10);
    expect(arts?.completedRequirementKeys).toHaveLength(7);
    expect(arts?.shiftSlots).toBe(4);
    expect(arts?.shiftSignupKeys).toHaveLength(3);
    expect(volunteerDay?.participantKeys).toHaveLength(6);
    expect(volunteerDay?.completedRequirementKeys).toHaveLength(4);
    expect(volunteerDay?.shiftSlots).toBe(3);
    expect(volunteerDay?.shiftSignupKeys).toHaveLength(2);
    expect(arts?.startDate).toBe("2026-12-01");
    expect(new Date(arts?.endDate ?? "").getTime()).toBeGreaterThan(new Date(volunteerDay?.startDate ?? "").getTime());
    expect(campEvents).toHaveLength(3);
    expect(campEvents.map((event) => event.participantKeys)).toEqual([
      ["camp-shared-volunteer"],
      ["camp-shared-volunteer"],
      ["camp-shared-volunteer"],
    ]);
  });

  it("rejects invalid dates rather than creating an expired or malformed demo", () => {
    expect(() => createEventsDemoFixture("2026-02-30")).toThrow("Demo anchor date must be a real YYYY-MM-DD date");
    expect(() => createEventsDemoFixture("next week")).toThrow("Demo anchor date must be a real YYYY-MM-DD date");
  });
});
