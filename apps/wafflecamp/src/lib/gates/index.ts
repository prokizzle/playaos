/**
 * Hard Gates - Compliance System
 *
 * A "lock-and-key" progression system ensuring members provide critical data
 * before accessing premium portal features.
 *
 * Gates:
 * - Active Gate: Block portal access until camp investment paid + waiver signed
 * - Shift Gate: Lock /member/shifts until Arrival/Departure dates confirmed
 * - Shelter Gate: Lock shelter placement until RV fees paid + dimensions entered
 */

export type GateStatus = "locked" | "unlocked";

export type GateType = "active" | "photo" | "profile" | "shift" | "shelter" | "admin";

export interface GateRequirement {
  id: string;
  label: string;
  status: "complete" | "pending" | "incomplete";
  actionUrl?: string;
  actionLabel?: string;
}

export interface GateResult {
  gate: GateType;
  status: GateStatus;
  requirements: GateRequirement[];
  message?: string;
}

export interface GateCheckInput {
  // Dues status (binary - paid any amount or not)
  hasPaidBaseDues?: boolean;
  hasPaidRvDues?: boolean;
  ownsRvShelter?: boolean; // true if user is owner of an RV-type shelter

  // Documents
  hasSignedWaiver?: boolean;

  // Profile dates
  arrivalDate?: string | null;
  departureDate?: string | null;

  // Shelter info (still needed for RV dimensions)
  rvLengthFt?: number | null;
  rvAmperage?: number | null;

  // Profile fields
  name?: string | null;
  phone?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  dietaryRestrictions?: string[] | null;
  tshirtSize?: string | null;
  transportMode?: string | null;

  // Photo
  hasProfilePhoto?: boolean;

  // Admin fields
  isAdmin?: boolean;
  hasInterviewerSetup?: boolean; // Has scheduling configured (Google or external link)
}

/**
 * Check Active Gate: Camp investment paid + waiver signed
 */
export function checkActiveGate(input: GateCheckInput): GateResult {
  const requirements: GateRequirement[] = [];

  // Check dues paid (binary: any payment counts as paid due to sliding scale)
  const duesPaid = input.hasPaidBaseDues === true;
  requirements.push({
    id: "dues",
    label: "Camp investment paid",
    status: duesPaid ? "complete" : "incomplete",
    actionUrl: duesPaid ? undefined : "/member/pay-dues",
    actionLabel: duesPaid ? undefined : "Pay camp investment",
  });

  // Check waiver signed
  const waiverSigned = input.hasSignedWaiver === true;
  requirements.push({
    id: "waiver",
    label: "Liability waiver signed",
    status: waiverSigned ? "complete" : "incomplete",
    actionUrl: waiverSigned ? undefined : "/member/documents",
    actionLabel: waiverSigned ? undefined : "Sign waiver",
  });

  const allComplete = requirements.every((r) => r.status === "complete");

  return {
    gate: "active",
    status: allComplete ? "unlocked" : "locked",
    requirements,
    message: allComplete ? undefined : "Complete these requirements to access full portal features",
  };
}

/**
 * Check Shift Gate: Arrival and departure dates set
 */
export function checkShiftGate(input: GateCheckInput): GateResult {
  const requirements: GateRequirement[] = [];

  // Check arrival date
  const hasArrival = !!input.arrivalDate;
  requirements.push({
    id: "arrival",
    label: "Arrival date confirmed",
    status: hasArrival ? "complete" : "incomplete",
    actionUrl: hasArrival ? undefined : "/member/profile",
    actionLabel: hasArrival ? undefined : "Set arrival date",
  });

  // Check departure date
  const hasDeparture = !!input.departureDate;
  requirements.push({
    id: "departure",
    label: "Departure date confirmed",
    status: hasDeparture ? "complete" : "incomplete",
    actionUrl: hasDeparture ? undefined : "/member/profile",
    actionLabel: hasDeparture ? undefined : "Set departure date",
  });

  const allComplete = requirements.every((r) => r.status === "complete");

  return {
    gate: "shift",
    status: allComplete ? "unlocked" : "locked",
    requirements,
    message: allComplete ? undefined : "Set your dates to sign up for shifts",
  };
}

/**
 * Check Shelter Gate: RV fees paid + dimensions entered (if RV owner)
 *
 * Key distinction: Only RV OWNERS need to pay RV dues and enter dimensions.
 * - Joining someone else's RV = no RV requirements
 * - Arriving by RV (transport_mode) alone = no RV requirements
 * - Owning an RV shelter = RV dues + dimensions required
 */
export function checkShelterGate(input: GateCheckInput): GateResult {
  const requirements: GateRequirement[] = [];

  // Only check RV-specific requirements for RV shelter OWNERS
  const ownsRv = input.ownsRvShelter === true;

  if (ownsRv) {
    // Check RV fees paid
    const rvDuesPaid = input.hasPaidRvDues === true;
    requirements.push({
      id: "rv_fees",
      label: "RV placement fee paid",
      status: rvDuesPaid ? "complete" : "incomplete",
      actionUrl: rvDuesPaid ? undefined : "/member/pay-rv-fees",
      actionLabel: rvDuesPaid ? undefined : "Pay RV fee",
    });

    // Check RV dimensions (still required for placement)
    const hasDimensions = !!input.rvLengthFt && input.rvLengthFt > 0;
    requirements.push({
      id: "rv_dimensions",
      label: "RV dimensions entered",
      status: hasDimensions ? "complete" : "incomplete",
      actionUrl: hasDimensions ? undefined : "/member/shelter",
      actionLabel: hasDimensions ? undefined : "Enter RV size",
    });
  }

  // Non-RV owners have no special requirements
  const allComplete = requirements.length === 0 || requirements.every((r) => r.status === "complete");

  return {
    gate: "shelter",
    status: allComplete ? "unlocked" : "locked",
    requirements,
    message: allComplete ? undefined : "Complete RV requirements to place your shelter",
  };
}

/**
 * Check Profile Gate: All basic info entered
 */
export function checkProfileGate(input: GateCheckInput): GateResult {
  const requirements: GateRequirement[] = [];

  const hasName = !!input.name && input.name.length > 0;
  requirements.push({
    id: "name",
    label: "Full Name",
    status: hasName ? "complete" : "incomplete",
    actionUrl: "/member/profile",
    actionLabel: "Add name",
  });

  const hasPhone = !!input.phone && input.phone.length > 0;
  requirements.push({
    id: "phone",
    label: "Phone Number",
    status: hasPhone ? "complete" : "incomplete",
    actionUrl: "/member/profile",
    actionLabel: "Add phone",
  });

  const hasEmergencyContact = !!input.emergencyContactName && !!input.emergencyContactPhone;
  requirements.push({
    id: "emergency_contact",
    label: "Emergency Contact",
    status: hasEmergencyContact ? "complete" : "incomplete",
    actionUrl: "/member/profile",
    actionLabel: "Add contact",
  });

  const hasDietary = !!input.dietaryRestrictions && input.dietaryRestrictions.length > 0;
  requirements.push({
    id: "dietary",
    label: "Dietary Restrictions (or None)",
    status: hasDietary ? "complete" : "incomplete",
    actionUrl: "/member/profile",
    actionLabel: "Update dietary",
  });

  const hasTshirt = !!input.tshirtSize;
  requirements.push({
    id: "tshirt",
    label: "T-Shirt Size",
    status: hasTshirt ? "complete" : "incomplete",
    actionUrl: "/member/profile",
    actionLabel: "Select size",
  });

  const hasTransport = !!input.transportMode;
  requirements.push({
    id: "transport",
    label: "Transport Mode",
    status: hasTransport ? "complete" : "incomplete",
    actionUrl: "/member/profile",
    actionLabel: "Select transport",
  });

  const allComplete = requirements.every((r) => r.status === "complete");

  return {
    gate: "profile",
    status: allComplete ? "unlocked" : "locked",
    requirements,
    message: allComplete ? undefined : "Complete your profile information",
  };
}

/**
 * Check Photo Gate: Profile photo uploaded
 * Soft gate — never hard-locks features. Prompts early in onboarding.
 */
export function checkPhotoGate(input: GateCheckInput): GateResult {
  const hasPhoto = input.hasProfilePhoto === true;
  return {
    gate: "photo",
    status: hasPhoto ? "unlocked" : "locked",
    requirements: [
      {
        id: "profile_photo",
        label: "Profile photo",
        status: hasPhoto ? "complete" : "incomplete",
        actionUrl: hasPhoto ? undefined : "/member/profile",
        actionLabel: hasPhoto ? undefined : "Upload photo",
      },
    ],
  };
}

/**
 * Check Admin Gate: Admin-specific setup requirements
 * Only applies to users with admin role
 */
export function checkAdminGate(input: GateCheckInput): GateResult {
  const requirements: GateRequirement[] = [];

  // Only check if user is an admin
  if (!input.isAdmin) {
    return {
      gate: "admin",
      status: "unlocked",
      requirements: [],
    };
  }

  // Check interviewer availability is configured
  const hasInterviewerSetup = input.hasInterviewerSetup === true;
  requirements.push({
    id: "interviewer_setup",
    label: "Interview scheduling configured",
    status: hasInterviewerSetup ? "complete" : "incomplete",
    actionUrl: hasInterviewerSetup ? undefined : "/admin/settings/scheduling",
    actionLabel: hasInterviewerSetup ? undefined : "Set up scheduling",
  });

  const allComplete = requirements.every((r) => r.status === "complete");

  return {
    gate: "admin",
    status: allComplete ? "unlocked" : "locked",
    requirements,
    message: allComplete ? undefined : "Complete your admin setup",
  };
}

/**
 * Check all gates and return combined status
 */
export function checkAllGates(input: GateCheckInput): {
  active: GateResult;
  photo: GateResult;
  profile: GateResult;
  shift: GateResult;
  shelter: GateResult;
  admin: GateResult;
  overallReadiness: number; // 0-100 percentage
} {
  const active = checkActiveGate(input);
  const photo = checkPhotoGate(input);
  const profile = checkProfileGate(input);
  const shift = checkShiftGate(input);
  const shelter = checkShelterGate(input);
  const admin = checkAdminGate(input);

  // Calculate overall readiness percentage
  const allRequirements = [
    ...active.requirements,
    ...photo.requirements,
    ...profile.requirements,
    ...shift.requirements,
    ...shelter.requirements,
    ...admin.requirements, // Include admin requirements if user is admin
  ];
  const completedCount = allRequirements.filter((r) => r.status === "complete").length;
  const overallReadiness =
    allRequirements.length > 0 ? Math.round((completedCount / allRequirements.length) * 100) : 100;

  return {
    active,
    photo,
    profile,
    shift,
    shelter,
    admin,
    overallReadiness,
  };
}
