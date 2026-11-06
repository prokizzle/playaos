/**
 * Hard Gates - Compliance System
 *
 * A "lock-and-key" progression system ensuring members provide critical data
 * before accessing premium portal features.
 *
 * Gates:
 * - Active Gate: Block portal access until Dues paid + Waiver signed
 * - Shift Gate: Lock /member/shifts until Arrival/Departure dates confirmed
 * - Shelter Gate: Lock shelter placement until RV fees paid + dimensions entered
 */

export type GateStatus = "locked" | "unlocked";

export type GateType = "active" | "shift" | "shelter" | "profile" | "admin";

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

  /** False when the event charges no dues (no fee tiers or assignment, nothing paid); skips dues. */
  duesApplicable?: boolean;

  // Documents
  hasSignedWaiver?: boolean;
  /** False when the event has no published waiver to sign (and none signed); skips the waiver. */
  waiverApplicable?: boolean;

  // Profile dates
  arrivalDate?: string | null;
  departureDate?: string | null;
  /** False when the event has camp logistics disabled; the portal hides the date fields then. */
  attendanceDatesApplicable?: boolean;

  // Shelter info (still needed for RV dimensions)
  rvLengthFt?: number | null;
  rvAmperage?: number | null;

  // Profile fields
  name?: string | null;
  phone?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  dietaryRestrictions?: string[] | null;
  /** False when the event has kitchen management disabled; skips the dietary requirement. */
  dietaryApplicable?: boolean;
  tshirtSize?: string | null;
  /** False when the event has camp logistics disabled; skips the shirt-size requirement. */
  tshirtSizeApplicable?: boolean;
  transportMode?: string | null;
  /** False when the event has camp logistics disabled; skips the transport requirement. */
  transportModeApplicable?: boolean;

  // Admin fields
  isAdmin?: boolean;
  /** Comma-joined admin_teams names for the active year (PLA-1127), null if unassigned. */
  adminTitle?: string | null;
  /** False when no admin team exists to assign to (event with no team linkage); skips admin_title. */
  adminTeamsApplicable?: boolean;
  hasInterviewerSetup?: boolean; // Has scheduling configured (Google or external link)
}

/**
 * Check Active Gate: Dues paid + Waiver signed
 */
export function checkActiveGate(input: GateCheckInput): GateResult {
  const requirements: GateRequirement[] = [];

  // Check dues paid (binary: any payment counts as paid due to sliding scale)
  const duesPaid = input.hasPaidBaseDues === true;
  if (duesPaid || input.duesApplicable !== false) {
    requirements.push({
      id: "dues",
      label: "Camp dues paid",
      status: duesPaid ? "complete" : "incomplete",
      actionUrl: duesPaid ? undefined : "/member/pay-dues",
      actionLabel: duesPaid ? undefined : "Pay dues",
    });
  }

  // Check waiver signed
  const waiverSigned = input.hasSignedWaiver === true;
  if (waiverSigned || input.waiverApplicable !== false) {
    requirements.push({
      id: "waiver",
      label: "Liability waiver signed",
      status: waiverSigned ? "complete" : "incomplete",
      actionUrl: waiverSigned ? undefined : "/member/documents",
      actionLabel: waiverSigned ? undefined : "Sign waiver",
    });
  }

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

  // Members cannot enter dates where the portal hides them; an already-set date still counts.
  const datesApplicable = input.attendanceDatesApplicable !== false;

  // Check arrival date
  const hasArrival = !!input.arrivalDate;
  if (hasArrival || datesApplicable) {
    requirements.push({
      id: "arrival",
      label: "Arrival date confirmed",
      status: hasArrival ? "complete" : "incomplete",
      actionUrl: hasArrival ? undefined : "/member/profile",
      actionLabel: hasArrival ? undefined : "Set arrival date",
    });
  }

  // Check departure date
  const hasDeparture = !!input.departureDate;
  if (hasDeparture || datesApplicable) {
    requirements.push({
      id: "departure",
      label: "Departure date confirmed",
      status: hasDeparture ? "complete" : "incomplete",
      actionUrl: hasDeparture ? undefined : "/member/profile",
      actionLabel: hasDeparture ? undefined : "Set departure date",
    });
  }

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

  // Label is "Dietary Restrictions (or None)" — an explicit empty array means
  // the member acknowledged the question and selected zero restrictions, which
  // should count as complete. Only null/undefined (never answered) is incomplete.
  if (input.dietaryApplicable !== false) {
    const hasDietary = input.dietaryRestrictions !== null && input.dietaryRestrictions !== undefined;
    requirements.push({
      id: "dietary",
      label: "Dietary Restrictions (or None)",
      status: hasDietary ? "complete" : "incomplete",
      actionUrl: "/member/profile",
      actionLabel: "Update dietary",
    });
  }

  if (input.tshirtSizeApplicable !== false) {
    const hasTshirt = !!input.tshirtSize;
    requirements.push({
      id: "tshirt",
      label: "T-Shirt Size",
      status: hasTshirt ? "complete" : "incomplete",
      actionUrl: "/member/profile",
      actionLabel: "Select size",
    });
  }

  if (input.transportModeApplicable !== false) {
    const hasTransport = !!input.transportMode;
    requirements.push({
      id: "transport",
      label: "Transport Mode",
      status: hasTransport ? "complete" : "incomplete",
      actionUrl: "/member/profile",
      actionLabel: "Select transport",
    });
  }

  const allComplete = requirements.every((r) => r.status === "complete");

  return {
    gate: "profile",
    status: allComplete ? "unlocked" : "locked",
    requirements,
    message: allComplete ? undefined : "Complete your profile information",
  };
}

/**
 * Check Admin Gate: Admin-specific setup requirements
 * Only applies to users with admin or super_admin role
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

  // Check admin is assigned to a team (PLA-1127 — replaces the old free-text admin_title)
  const hasAdminTitle = !!input.adminTitle && input.adminTitle.trim().length > 0;
  if (hasAdminTitle || input.adminTeamsApplicable !== false) {
    requirements.push({
      id: "admin_title",
      label: "Assigned to an admin team",
      status: hasAdminTitle ? "complete" : "incomplete",
      actionUrl: hasAdminTitle ? undefined : "/admin/settings/teams",
      actionLabel: hasAdminTitle ? undefined : "Assign to a team",
    });
  }

  // Check interviewer availability is configured
  const hasInterviewerSetup = input.hasInterviewerSetup === true;
  requirements.push({
    id: "interviewer_setup",
    label: "Vibe check scheduling configured",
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
  profile: GateResult;
  shift: GateResult;
  shelter: GateResult;
  admin: GateResult;
  overallReadiness: number; // 0-100 percentage
} {
  const active = checkActiveGate(input);
  const profile = checkProfileGate(input);
  const shift = checkShiftGate(input);
  const shelter = checkShelterGate(input);
  const admin = checkAdminGate(input);

  // Calculate overall readiness percentage
  const allRequirements = [
    ...active.requirements,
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
    profile,
    shift,
    shelter,
    admin,
    overallReadiness,
  };
}
