import { describe, expect, it } from "vitest";

import { formatCandidateLabel, matchesInviteQuery } from "./invite-candidate-match";

function candidate(overrides: Partial<Parameters<typeof matchesInviteQuery>[0]> = {}) {
  return { id: "c1", firstName: "Alice", lastName: "Wonder", email: "alice@campfire.org", ...overrides };
}

describe("matchesInviteQuery", () => {
  it("matches on first name via CONTAINS", () => {
    expect(matchesInviteQuery(candidate(), "ali")).toBe(true);
  });

  it("matches on last name via CONTAINS", () => {
    expect(matchesInviteQuery(candidate(), "wond")).toBe(true);
  });

  it("matches on email local-part via ordered subsequence (3+ chars)", () => {
    // "ale" is an ordered subsequence of "alice" (a-l-i-c-e) but not a substring.
    expect(matchesInviteQuery(candidate(), "ale")).toBe(true);
  });

  it("does not match email local-part below the 3-char minimum", () => {
    const c = candidate({ firstName: "Marcus", lastName: "Lee", email: "ab@campfire.org" });
    expect(matchesInviteQuery(c, "ab")).toBe(false);
  });

  it("matches the full address via CONTAINS only when the query contains @", () => {
    expect(matchesInviteQuery(candidate(), "alice@campfire")).toBe(true);
  });

  it("does not cross-match a shared email domain when the query has no @ (regression)", () => {
    // Two members on the same camp domain, searched by domain fragment alone (no @) —
    // neither should match via the domain; only via their own name or local-part.
    const alice = candidate({ id: "a", firstName: "Alice", lastName: "Wonder", email: "alice@campfire.org" });
    const bob = candidate({ id: "b", firstName: "Bob", lastName: "Builder", email: "bob@campfire.org" });
    expect(matchesInviteQuery(alice, "campfire")).toBe(false);
    expect(matchesInviteQuery(bob, "campfire")).toBe(false);
  });

  it("does match a shared-domain member when the query includes @", () => {
    const bob = candidate({ id: "b", firstName: "Bob", lastName: "Builder", email: "bob@campfire.org" });
    expect(matchesInviteQuery(bob, "bob@campfire.org")).toBe(true);
    // A different member's local part on the same domain shouldn't match.
    expect(matchesInviteQuery(candidate(), "bob@campfire.org")).toBe(false);
  });

  it("returns false for an empty query", () => {
    expect(matchesInviteQuery(candidate(), "")).toBe(false);
    expect(matchesInviteQuery(candidate(), "   ")).toBe(false);
  });

  it("returns false when nothing matches", () => {
    expect(matchesInviteQuery(candidate(), "zzz")).toBe(false);
  });

  it("handles a null email gracefully", () => {
    expect(matchesInviteQuery(candidate({ email: null }), "ali")).toBe(true);
    expect(matchesInviteQuery(candidate({ email: null }), "unknown")).toBe(false);
  });
});

describe("formatCandidateLabel", () => {
  it("formats as 'First L.'", () => {
    expect(formatCandidateLabel({ firstName: "Alice", lastName: "Wonder" })).toBe("Alice W.");
  });

  it("falls back to first name only when last name is blank", () => {
    expect(formatCandidateLabel({ firstName: "Alice", lastName: "" })).toBe("Alice");
  });
});
