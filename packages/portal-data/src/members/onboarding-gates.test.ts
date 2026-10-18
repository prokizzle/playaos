import { describe, expect, it } from "vitest";

import { buildMemberGatePlan, type MemberGateFacts } from "./onboarding-gates";

function facts(overrides: Partial<MemberGateFacts> = {}): MemberGateFacts {
  return {
    year: 2027,
    profile: {
      role: "member",
      onboardingPasswordDone: false,
      firstName: "",
      lastName: "",
      phone: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      dietaryRestrictions: null,
      tshirtSize: null,
    },
    campYear: null,
    documents: [{ id: "contract" }, { id: "waiver" }],
    signedDocumentIds: [],
    hasConfirmedShelter: false,
    ...overrides,
  };
}
const completeProfile = {
  role: "member",
  onboardingPasswordDone: true,
  firstName: "Test",
  lastName: "Camper",
  phone: "555",
  emergencyContactName: "Friend",
  emergencyContactPhone: "556",
  dietaryRestrictions: ["none"],
  tshirtSize: "M",
};

describe("canonical member onboarding plan", () => {
  it("returns an ordered plan and counts all outstanding applicable steps", () => {
    const plan = buildMemberGatePlan(facts());
    expect(plan.year).toBe(2027);
    expect(plan.steps.map((step) => step.id)).toEqual(["attendance", "account", "documents", "profile", "shelter"]);
    expect(plan.nextGate).toBe("attendance");
    expect(plan.remainingCount).toBe(5);
    expect(plan.totalCount).toBe(5);
    expect(plan.steps.find((step) => step.id === "account")?.skippable).toBe(true);
  });

  it("derives advancement from canonical facts rather than client completion flags", () => {
    const input = facts({
      campYear: { attendanceResponse: "attending", transportMode: null, shelterWizardDone: false },
    });
    expect(buildMemberGatePlan(input).nextGate).toBe("account");
    input.profile.onboardingPasswordDone = true;
    expect(buildMemberGatePlan(input).nextGate).toBe("documents");
    input.signedDocumentIds = ["contract"];
    expect(buildMemberGatePlan(input).nextGate).toBe("documents");
    input.signedDocumentIds = ["contract", "waiver"];
    const afterSigning = buildMemberGatePlan(input);
    expect(afterSigning.nextGate).toBe("profile");
    expect(afterSigning.remainingCount).toBe(2);
    expect(
      afterSigning.steps.find((step) => step.id === "documents")?.requirements.every((item) => item.complete),
    ).toBe(true);
    input.profile = completeProfile;
    input.campYear = { attendanceResponse: "attending", transportMode: "rv", shelterWizardDone: false };
    expect(buildMemberGatePlan(input).nextGate).toBe("shelter");
    input.hasConfirmedShelter = true;
    expect(buildMemberGatePlan(input)).toMatchObject({ nextGate: null, remainingCount: 0, totalCount: 5 });
  });

  it("recognizes existing signatures and ignores signatures for other documents", () => {
    const plan = buildMemberGatePlan(
      facts({
        profile: completeProfile,
        campYear: { attendanceResponse: "attending", transportMode: "rv", shelterWizardDone: true },
        signedDocumentIds: ["contract", "unrelated"],
      }),
    );
    expect(plan.nextGate).toBe("documents");
    expect(plan.steps.find((step) => step.id === "documents")?.requirements).toEqual([
      { id: "contract", complete: true },
      { id: "waiver", complete: false },
    ]);
  });

  it("bypasses member preparation for applicants", () => {
    const plan = buildMemberGatePlan(facts({ profile: { ...completeProfile, role: "applicant" } }));
    expect(plan).toMatchObject({ nextGate: null, remainingCount: 0, totalCount: 0 });
    expect(plan.steps.every((step) => step.status === "not_applicable")).toBe(true);
  });

  it("keeps attendance unresolved after opting out without requiring camp preparation", () => {
    const plan = buildMemberGatePlan(
      facts({
        profile: completeProfile,
        campYear: { attendanceResponse: "not_attending", transportMode: null, shelterWizardDone: false },
      }),
    );
    expect(plan).toMatchObject({ nextGate: "attendance", remainingCount: 1, totalCount: 2 });
    expect(plan.steps.filter((step) => step.status === "not_applicable").map((step) => step.id)).toEqual([
      "documents",
      "profile",
      "shelter",
    ]);
  });

  it("accepts a shelter acknowledgement without inventing an assignment", () => {
    const plan = buildMemberGatePlan(
      facts({
        profile: completeProfile,
        documents: [],
        campYear: { attendanceResponse: "attending", transportMode: "rideshare", shelterWizardDone: true },
      }),
    );
    expect(plan.nextGate).toBeNull();
  });

  it("returns the exact unmet profile groups for the form to render", () => {
    const plan = buildMemberGatePlan(
      facts({
        profile: { ...completeProfile, phone: "  ", dietaryRestrictions: [] },
        campYear: { attendanceResponse: "attending", transportMode: "rv", shelterWizardDone: true },
        documents: [],
      }),
    );
    expect(plan.nextGate).toBe("profile");
    expect(
      plan.steps
        .find((step) => step.id === "profile")
        ?.requirements.filter((item) => !item.complete)
        .map((item) => item.id),
    ).toEqual(["phone", "dietary_restrictions"]);
  });
});
