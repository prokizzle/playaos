import { describe, expect, it } from "vitest";

import { formatFirstNameLastInitial, type ShelterInviteCandidate, searchInviteCandidates } from "./invite-candidates";

function candidate(overrides: Partial<ShelterInviteCandidate> & Pick<ShelterInviteCandidate, "id">) {
  return {
    firstName: "",
    lastName: "",
    displayName: "",
    email: "",
    photoUrl: null,
    gravatarUrl: null,
    ...overrides,
  } satisfies ShelterInviteCandidate;
}

const nick = candidate({
  id: "nick",
  firstName: "Nick",
  lastName: "Parker",
  displayName: "Nick P.",
  email: "nick.parker@camp.example",
});
const nicole = candidate({
  id: "nicole",
  firstName: "Nicole",
  lastName: "Brooks",
  displayName: "Nicole B.",
  email: "nicole.brooks@camp.example",
});
const jose = candidate({
  id: "jose",
  firstName: "José",
  lastName: "Álvarez",
  displayName: "José Á.",
  email: "jose.alvarez@camp.example",
});
const sam = candidate({
  id: "sam",
  firstName: "Sam",
  lastName: "Wu",
  displayName: "Sam W.",
  email: "sam.wu@camp.example",
});
const leo = candidate({
  id: "leo",
  firstName: "Leo",
  lastName: "Wells",
  displayName: "Leo W.",
  email: "leo.wells@camp.example",
});
const drew = candidate({
  id: "drew",
  firstName: "Drew",
  lastName: "Lee",
  displayName: "Drew L.",
  email: "drew.lee@othercamp.example",
});

// Most of the camp shares one domain — the configuration that exposes
// subsequence matching over a full address.
const CANDIDATES = [nick, nicole, jose, sam, leo, drew];

const idsFor = (query: string, limit?: number) =>
  searchInviteCandidates(CANDIDATES, query, limit).map((match) => match.id);

describe("formatFirstNameLastInitial", () => {
  it("renders first name plus last initial", () => {
    expect(formatFirstNameLastInitial("Nick", "Parker")).toBe("Nick P.");
  });

  it("uppercases a lowercase last initial", () => {
    expect(formatFirstNameLastInitial("nick", "parker")).toBe("nick P.");
  });

  it("returns just the first name when there is no last name", () => {
    expect(formatFirstNameLastInitial("Nick", "")).toBe("Nick");
    expect(formatFirstNameLastInitial("Nick", null)).toBe("Nick");
  });

  it("returns the last name when there is no first name", () => {
    expect(formatFirstNameLastInitial("", "Parker")).toBe("Parker");
    expect(formatFirstNameLastInitial(null, "Parker", null)).toBe("Parker");
    // A one-word fallback carries no more information than the last name.
    expect(formatFirstNameLastInitial("", "Parker", "Parker")).toBe("Parker");
  });

  it("prefers a two-part fallback over a bare last name", () => {
    expect(formatFirstNameLastInitial("", "Parker", "Nick Parker")).toBe("Nick P.");
  });

  it("falls back to splitting the generated name column", () => {
    expect(formatFirstNameLastInitial("", "", "Nick Parker")).toBe("Nick P.");
    expect(formatFirstNameLastInitial(null, null, "Nick van der Berg")).toBe("Nick B.");
  });

  it("returns a single-word fallback name unchanged", () => {
    expect(formatFirstNameLastInitial("", "", "Cheddar")).toBe("Cheddar");
  });

  it("returns a placeholder when nothing is available", () => {
    expect(formatFirstNameLastInitial(null, null, null)).toBe("Unknown member");
    expect(formatFirstNameLastInitial("  ", "  ", "   ")).toBe("Unknown member");
  });
});

describe("searchInviteCandidates", () => {
  it("returns the head of the list for an empty query", () => {
    expect(idsFor("")).toEqual(["nick", "nicole", "jose", "sam", "leo", "drew"]);
    expect(idsFor("   ")).toEqual(["nick", "nicole", "jose", "sam", "leo", "drew"]);
  });

  it("matches on first name and ranks prefixes first", () => {
    expect(idsFor("nic")).toEqual(["nick", "nicole"]);
  });

  it("matches on last name", () => {
    expect(idsFor("wu")).toEqual(["sam"]);
    expect(idsFor("brooks")).toEqual(["nicole"]);
  });

  it("is case insensitive", () => {
    expect(idsFor("PARKER")).toEqual(["nick"]);
  });

  it("matches across first and last name in one query", () => {
    expect(idsFor("nick par")).toEqual(["nick"]);
  });

  it("matches name tokens in either order", () => {
    expect(idsFor("parker nick")).toEqual(["nick"]);
  });

  it("matches email fuzzily as an in-order subsequence", () => {
    expect(idsFor("npark")).toEqual(["nick"]);
  });

  it("matches the name the row actually renders", () => {
    expect(idsFor("Nick P.")).toEqual(["nick"]);
    expect(idsFor("Leo W.")).toEqual(["leo"]);
  });

  it("matches a domain only when the query contains an @", () => {
    expect(idsFor("@othercamp")).toEqual(["drew"]);
    expect(idsFor("nick.parker@camp.example")).toEqual(["nick"]);
  });

  it("does not let a shared email domain pollute results", () => {
    // Every letter of the shared "@camp.example" is otherwise a subsequence of
    // every candidate, which would return the whole camp for these queries.
    expect(idsFor("camp.example")).toEqual([]);
    expect(idsFor("ampl")).toEqual([]);
    expect(idsFor("cmp")).toEqual([]);
  });

  it("ignores diacritics on both sides", () => {
    expect(idsFor("jose")).toEqual(["jose"]);
    expect(idsFor("alvarez")).toEqual(["jose"]);
    expect(idsFor("José")).toEqual(["jose"]);
  });

  it("returns nothing when no field matches", () => {
    expect(idsFor("zzzz")).toEqual([]);
  });

  it("does not subsequence-match short queries against names", () => {
    // "sm" is a subsequence of "Sam" but not a substring — names require a
    // contiguous hit so two-letter queries stay useful.
    expect(idsFor("sm")).toEqual([]);
  });

  it("respects the result limit", () => {
    expect(idsFor("", 2)).toEqual(["nick", "nicole"]);
  });

  it("does not mutate the input list", () => {
    const input = [...CANDIDATES];
    searchInviteCandidates(input, "nic");
    expect(input).toEqual(CANDIDATES);
  });
});
