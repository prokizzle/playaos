import { describe, expect, it } from "vitest";

import {
  presentDirectoryMember,
  presentMember,
  presentMemberForAdmin,
  presentMemberSummary,
  presentMemberSummaryForAdmin,
} from "./member-presenter";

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

  it("defaults the enrichment fields when none is supplied", () => {
    const summary = presentMemberSummary(member);
    expect(summary.yearsAttended).toEqual([]);
    expect(summary.attendanceResponse).toBeNull();
  });

  it("carries the supplied enrichment", () => {
    const summary = presentMemberSummary(member, { yearsAttended: [2024, 2025], attendanceResponse: "attending" });
    expect(summary.yearsAttended).toEqual([2024, 2025]);
    expect(summary.attendanceResponse).toBe("attending");
  });

  it("carries the 747 alumni flag, defaulting to false (PLA-1189)", () => {
    expect(presentMemberSummary(member).is747Alumni).toBe(false);
    expect(presentMemberSummary({ ...member, is747Alumni: true }).is747Alumni).toBe(true);
  });
});

describe("presentMemberSummaryForAdmin", () => {
  it("adds contact, admin and shelter fields the public summary omits", () => {
    const out = presentMemberSummaryForAdmin(
      { ...member, adminRoles: ["finance"], invitedAt: "2026-02-01T00:00:00.000Z" },
      { shelterWizardDone: true, shelterAssignmentStatus: "confirmed" },
    );
    expect(out.phone).toBe("555-0100");
    expect(out.adminRoles).toEqual(["finance"]);
    expect(out.invitedAt).toBe("2026-02-01T00:00:00.000Z");
    expect(out.shelterWizardDone).toBe(true);
    expect(out.shelterAssignmentStatus).toBe("confirmed");
  });

  it("normalizes absent admin fields", () => {
    const out = presentMemberSummaryForAdmin(member);
    expect(out.adminRoles).toEqual([]);
    expect(out.invitedAt).toBeNull();
    expect(out.shelterWizardDone).toBeNull();
    expect(out.shelterAssignmentStatus).toBeNull();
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

it("preserves prior Burning Man attendance for the acting member checklist", () => {
  expect(presentMember({ ...member, burningManBefore: false })).toHaveProperty("burningManBefore", false);
  expect(presentMember({ ...member, burningManBefore: true })).toHaveProperty("burningManBefore", true);
});

describe("fixed directory projection", () => {
  it("gates socials on explicit opt-in and strips contacts and administrative fields", () => {
    expect(presentDirectoryMember({ ...member, showSocialsInDirectory: true }).socialMedia).toEqual({
      instagram: "ada",
    });
    for (const optIn of [undefined, false, null]) {
      const result = presentDirectoryMember({ ...member, showSocialsInDirectory: optIn });
      expect(result.socialMedia).toBeNull();
      expect(result.showSocialsInDirectory).toBe(false);
      expect(result).not.toHaveProperty("email");
      expect(result).not.toHaveProperty("emergencyContactPhone");
    }
  });
});

it.each([presentMemberSummary, presentDirectoryMember])("sanitizes opted-in social values in %s", (present) => {
  expect(
    present({
      ...member,
      showSocialsInDirectory: true,
      socialMedia: { instagram: "ada", facebook: { nested: true }, twitter: 42, tiktok: null },
    }).socialMedia,
  ).toEqual({ instagram: "ada" });
  for (const raw of [null, undefined, "invalid", ["invalid"], { facebook: false }]) {
    expect(present({ ...member, showSocialsInDirectory: true, socialMedia: raw }).socialMedia).toBeNull();
  }
  expect(
    present({ ...member, showSocialsInDirectory: false, socialMedia: { instagram: "ada" } }).socialMedia,
  ).toBeNull();
});
