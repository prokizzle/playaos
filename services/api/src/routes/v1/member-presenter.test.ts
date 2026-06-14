import { describe, expect, it } from "vitest";

import { presentMember, presentMemberSummary } from "./member-presenter";

const member = {
  id: "member-1",
  firstName: "Ada",
  lastName: "Lovelace",
  name: "Ada Lovelace",
  email: "ada@example.com",
  phone: "555-0100",
  role: "member",
  status: "active",
  orgId: "org-1",
  createdAt: "2026-06-13T00:00:00.000Z",
  socialMedia: { instagram: "ada" },
  emergencyContactName: "Byron",
  emergencyContactRelationship: "parent",
  emergencyContactPhone: "555-0101",
};

describe("presentMemberSummary", () => {
  it("exposes social media only when the member opted in", () => {
    expect(presentMemberSummary({ ...member, showSocialsInDirectory: true }).socialMedia).toEqual({ instagram: "ada" });
    expect(presentMemberSummary({ ...member, showSocialsInDirectory: false }).socialMedia).toBeNull();
  });

  it("normalizes missing opt-in to undefined in the response flag", () => {
    expect(presentMemberSummary(member).showSocialsInDirectory).toBeUndefined();
  });

  it("omits phone and emergency contact fields for list responses", () => {
    const summary = presentMemberSummary(member);
    expect(summary).not.toHaveProperty("phone");
    expect(summary).not.toHaveProperty("emergencyContactName");
    expect(summary).not.toHaveProperty("emergencyContactRelationship");
    expect(summary).not.toHaveProperty("emergencyContactPhone");
  });
});

describe("presentMember", () => {
  it("includes phone and emergency contact fields for detail responses", () => {
    expect(presentMember(member)).toMatchObject({
      phone: "555-0100",
      emergencyContactName: "Byron",
      emergencyContactRelationship: "parent",
      emergencyContactPhone: "555-0101",
    });
  });
});
