/** Server-owned onboarding policy. UI consumers render this plan rather than deriving it. */
export const MEMBER_GATE_IDS = ["attendance", "account", "documents", "profile", "shelter"] as const;
export type MemberGateId = (typeof MEMBER_GATE_IDS)[number];
export interface MemberGateStep {
  id: MemberGateId;
  status: "complete" | "pending" | "not_applicable";
  skippable: boolean;
  requirements: { id: string; complete: boolean }[];
}
export interface MemberGatePlan {
  year: number;
  steps: MemberGateStep[];
  nextGate: MemberGateId | null;
  remainingCount: number;
  totalCount: number;
}
export interface MemberGateFacts {
  year: number;
  profile: {
    role: string | null;
    onboardingPasswordDone: boolean | null;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    dietaryRestrictions: string[] | null;
    tshirtSize: string | null;
  };
  campYear: {
    attendanceResponse: string | null;
    transportMode: string | null;
    shelterWizardDone: boolean | null;
  } | null;
  documents: { id: string }[];
  signedDocumentIds: string[];
  hasConfirmedShelter: boolean;
}
const hasText = (value: unknown) => typeof value === "string" && value.trim().length > 0;

export function buildMemberGatePlan(facts: MemberGateFacts): MemberGatePlan {
  const { profile, campYear } = facts;
  const member = profile.role !== "applicant";
  const preparationApplies = member && campYear?.attendanceResponse !== "not_attending";
  const signed = new Set(facts.signedDocumentIds);
  const step = (
    id: MemberGateId,
    applicable: boolean,
    requirements: MemberGateStep["requirements"],
    skippable = false,
  ): MemberGateStep => ({
    id,
    status: !applicable ? "not_applicable" : requirements.every((item) => item.complete) ? "complete" : "pending",
    skippable,
    requirements: applicable ? requirements : [],
  });
  const steps = [
    step("attendance", member, [{ id: "attending", complete: campYear?.attendanceResponse === "attending" }]),
    step("account", member, [{ id: "acknowledged", complete: profile.onboardingPasswordDone === true }], true),
    step(
      "documents",
      preparationApplies,
      facts.documents.map((document) => ({ id: document.id, complete: signed.has(document.id) })),
    ),
    step("profile", preparationApplies, [
      { id: "name", complete: hasText(profile.firstName) && hasText(profile.lastName) },
      { id: "phone", complete: hasText(profile.phone) },
      {
        id: "emergency_contact",
        complete: hasText(profile.emergencyContactName) && hasText(profile.emergencyContactPhone),
      },
      { id: "dietary_restrictions", complete: (profile.dietaryRestrictions?.length ?? 0) > 0 },
      { id: "tshirt_size", complete: hasText(profile.tshirtSize) },
      { id: "transport_mode", complete: hasText(campYear?.transportMode) },
    ]),
    step(
      "shelter",
      preparationApplies,
      [{ id: "shelter_setup", complete: facts.hasConfirmedShelter || campYear?.shelterWizardDone === true }],
      true,
    ),
  ];
  const pending = steps.filter((item) => item.status === "pending");
  return {
    year: facts.year,
    steps,
    nextGate: pending[0]?.id ?? null,
    remainingCount: pending.length,
    totalCount: steps.filter((item) => item.status !== "not_applicable").length,
  };
}
