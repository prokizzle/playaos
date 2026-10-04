import { describe, expect, it } from "vitest";

import { presentMember, presentMemberForAdmin, presentMemberSummary } from "./member-presenter";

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

  it("omits the admin-only editable fields", () => {
    const out = presentMember({ ...member, tshirtSize: "M", birthday: "1990-01-01" });
    expect(out).not.toHaveProperty("tshirtSize");
    expect(out).not.toHaveProperty("birthday");
    expect(out).not.toHaveProperty("referredByUserId");
    expect(out).not.toHaveProperty("isTestAccount");
  });
});

describe("presentMemberForAdmin", () => {
  it("includes the editable profile fields the member shape omits", () => {
    expect(
      presentMemberForAdmin({
        ...member,
        referredByUserId: "ref-1",
        birthday: "1990-01-01",
        dietaryRestrictions: ["vegan"],
        otherAllergies: "nuts",
        hasEpipen: true,
        tshirtSize: "M",
        teamInterests: ["kitchen"],
        homeCity: "Reno",
        directoryNameDisplay: "playa_name",
        isTestAccount: true,
      }),
    ).toMatchObject({
      referredByUserId: "ref-1",
      birthday: "1990-01-01",
      dietaryRestrictions: ["vegan"],
      otherAllergies: "nuts",
      hasEpipen: true,
      tshirtSize: "M",
      teamInterests: ["kitchen"],
      homeCity: "Reno",
      directoryNameDisplay: "playa_name",
      isTestAccount: true,
    });
  });

  it("normalizes absent optional fields and defaults isTestAccount", () => {
    const out = presentMemberForAdmin(member);
    expect(out.referredByUserId).toBeNull();
    expect(out.birthday).toBeNull();
    expect(out.dietaryRestrictions).toBeNull();
    expect(out.isTestAccount).toBe(false);
  });

  it("never exposes credentials", () => {
    const out = presentMemberForAdmin(member) as Record<string, unknown>;
    expect(out).not.toHaveProperty("calendarFeedToken");
    expect(out).not.toHaveProperty("referralCode");
    expect(out).not.toHaveProperty("expoPushToken");
  });
});
