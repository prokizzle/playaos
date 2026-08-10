import { describe, expect, it } from "vitest";

import { groupMembersByDuesType } from "./group-members-by-dues-type";

describe("groupMembersByDuesType", () => {
  it("groups and sums members by dues type", () => {
    const grouped = groupMembersByDuesType([
      { duesType: "base_dues", userId: "u1", name: "Zoe", email: "z@x.com", total: "100" },
      { duesType: "base_dues", userId: "u2", name: "Amy", email: "a@x.com", total: "50" },
      { duesType: "base_dues", userId: "u1", name: "Zoe", email: "z@x.com", total: "25" },
      { duesType: "donation", userId: "u1", name: "Zoe", email: "z@x.com", total: "10" },
      { duesType: null, userId: "u3", name: "Skip", email: null, total: "99" },
    ]);

    expect(grouped.base_dues).toEqual([
      { userId: "u2", name: "Amy", email: "a@x.com", total: 50 },
      { userId: "u1", name: "Zoe", email: "z@x.com", total: 125 },
    ]);
    expect(grouped.donation).toEqual([{ userId: "u1", name: "Zoe", email: "z@x.com", total: 10 }]);
    expect(Object.keys(grouped).sort()).toEqual(["base_dues", "donation"]);
  });
});
