import { describe, expect, it } from "vitest";

import { GENERAL_SECTION_LABEL, groupPastResources, pastResourceSections } from "./past-resource-groups";

const doc = (id: string, year: number, eventName: string | null, eventId: string | null = eventName) => ({
  id,
  year,
  eventId,
  eventName,
});

describe("groupPastResources", () => {
  it("groups rows by year in input order", () => {
    const rows = [doc("a", 2026, null), doc("b", 2026, "Burn"), doc("c", 2024, "Regional")];
    expect(groupPastResources(rows)).toEqual([
      { year: 2026, documents: [rows[0], rows[1]] },
      { year: 2024, documents: [rows[2]] },
    ]);
  });
});

describe("pastResourceSections", () => {
  const sourceOf = (row: { eventId: string | null; eventName: string | null }) => row;
  const section = (eventId: string | null, eventName: string | null, documents: unknown[]) => ({
    eventId,
    eventName,
    documents,
  });

  it("keeps a year with one past event as a single section", () => {
    const rows = [doc("a", 2026, "Burn"), doc("b", 2026, "Burn")];
    expect(pastResourceSections(rows, sourceOf)).toEqual([section("Burn", "Burn", rows)]);
  });

  it("splits two events of one year into one section each", () => {
    const rows = [doc("a", 2026, "Main burn"), doc("b", 2026, "Spring burn"), doc("c", 2026, "Main burn")];
    expect(pastResourceSections(rows, sourceOf)).toEqual([
      section("Main burn", "Main burn", [rows[0], rows[2]]),
      section("Spring burn", "Spring burn", [rows[1]]),
    ]);
  });

  it("puts annual resources in their own null-named section beside an event", () => {
    const rows = [doc("a", 2026, null), doc("b", 2026, "Burn")];
    expect(pastResourceSections(rows, sourceOf).map((section) => section.eventName)).toEqual([null, "Burn"]);
    expect(GENERAL_SECTION_LABEL).toBe("General");
  });

  it("keeps two same-named events of a year apart, keyed by event id", () => {
    const rows = [doc("a", 2026, "Burn", "ev-1"), doc("b", 2026, "Burn", "ev-2"), doc("c", 2026, "Burn", "ev-1")];
    expect(pastResourceSections(rows, sourceOf)).toEqual([
      section("ev-1", "Burn", [rows[0], rows[2]]),
      section("ev-2", "Burn", [rows[1]]),
    ]);
  });
});
