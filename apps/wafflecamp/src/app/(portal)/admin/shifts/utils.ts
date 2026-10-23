/**
 * Pure utility functions for shift management.
 * These are exported separately from actions.ts so client components can import them.
 */

interface ShiftTime {
  shift_date: string;
  start_time: string;
  end_time: string;
}

interface SignupWithRole {
  role: string;
  member_name: string;
}

interface ShiftSignupForQuota {
  shift_type_name: string;
  status: string;
}

/**
 * Shift types that count toward waffle quota
 */
const WAFFLE_SHIFT_TYPES = ["Waffle Service", "Waffles", "Waffle"];

/**
 * Shift types that count toward dinner quota (cooking OR serving/cleaning)
 */
const DINNER_SHIFT_TYPES = ["Dinner Prep", "Dinner Serving", "Dinner Cleanup", "Dinner", "Cooking", "Serving"];

/**
 * Validates if a member can be assigned to a shift based on their travel dates.
 * This prevents the common error of assigning someone to a shift before they arrive
 * or after they depart.
 */
export function validateShiftAssignment(
  shiftDate: string,
  memberDates: { arrival_date: string | null; departure_date: string | null },
): { valid: true } | { valid: false; error: string } {
  const { arrival_date, departure_date } = memberDates;

  // If no travel dates set, allow assignment (user can update later)
  if (!arrival_date && !departure_date) {
    return { valid: true };
  }

  const shift = new Date(shiftDate);

  // Check if member arrives after shift date
  if (arrival_date) {
    const arrival = new Date(arrival_date);
    if (shift < arrival) {
      return { valid: false, error: "Member arrives after this shift date" };
    }
  }

  // Check if member departs before shift date
  if (departure_date) {
    const departure = new Date(departure_date);
    if (shift > departure) {
      return { valid: false, error: "Member departs before this shift date" };
    }
  }

  return { valid: true };
}

/**
 * Calculates a member's shift quota status.
 * Per NotebookLM: Each member must complete 1 waffle shift + 1 dinner shift.
 */
export function getMemberShiftQuotaStatus(signups: ShiftSignupForQuota[]): {
  waffleComplete: boolean;
  dinnerComplete: boolean;
  status: "complete" | "incomplete" | "none";
  waffleCount: number;
  dinnerCount: number;
} {
  // Only count confirmed signups (not cancelled)
  const confirmedSignups = signups.filter((s) => s.status !== "cancelled");

  const waffleCount = confirmedSignups.filter((s) =>
    WAFFLE_SHIFT_TYPES.some((type) => s.shift_type_name.toLowerCase().includes(type.toLowerCase())),
  ).length;

  const dinnerCount = confirmedSignups.filter((s) =>
    DINNER_SHIFT_TYPES.some((type) => s.shift_type_name.toLowerCase().includes(type.toLowerCase())),
  ).length;

  const waffleComplete = waffleCount >= 1;
  const dinnerComplete = dinnerCount >= 1;

  let status: "complete" | "incomplete" | "none";
  if (waffleComplete && dinnerComplete) {
    status = "complete";
  } else if (waffleCount === 0 && dinnerCount === 0) {
    status = "none";
  } else {
    status = "incomplete";
  }

  return {
    waffleComplete,
    dinnerComplete,
    status,
    waffleCount,
    dinnerCount,
  };
}

/**
 * Returns coverage status for a shift.
 * Used for visual indicators (Red = understaffed, Green = full).
 */
export function getShiftCoverageStatus(
  signupCount: number,
  maxSlots: number,
): {
  status: "understaffed" | "full" | "overstaffed";
  signupCount: number;
  maxSlots: number;
  gap: number;
} {
  const gap = maxSlots - signupCount;

  let status: "understaffed" | "full" | "overstaffed";
  if (signupCount < maxSlots) {
    status = "understaffed";
  } else if (signupCount === maxSlots) {
    status = "full";
  } else {
    status = "overstaffed";
  }

  return {
    status,
    signupCount,
    maxSlots,
    gap,
  };
}

/**
 * Checks if a new shift overlaps with any existing shifts.
 * Prevents double-booking members for simultaneous shifts.
 */
export function checkShiftOverlap(
  newShift: ShiftTime,
  existingShifts: ShiftTime[],
): { hasOverlap: false } | { hasOverlap: true; conflictingShift: ShiftTime } {
  for (const existing of existingShifts) {
    // Must be same day to overlap
    if (existing.shift_date !== newShift.shift_date) {
      continue;
    }

    // Convert times to comparable numbers (minutes since midnight)
    const newStart = timeToMinutes(newShift.start_time);
    const newEnd = timeToMinutes(newShift.end_time);
    const existStart = timeToMinutes(existing.start_time);
    const existEnd = timeToMinutes(existing.end_time);

    // Check for overlap: new shift starts before existing ends AND new shift ends after existing starts
    // Back-to-back (newStart === existEnd) is allowed
    if (newStart < existEnd && newEnd > existStart) {
      return { hasOverlap: true, conflictingShift: existing };
    }
  }

  return { hasOverlap: false };
}

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Checks if a shift has at least one lead/responsible adult assigned.
 * Per NotebookLM: Every shift requires at least one assigned Lead/Responsible Adult.
 */
export function checkResponsibleAdultRequirement(
  signups: SignupWithRole[],
): { hasLead: true; leadName: string } | { hasLead: false; leadName: null } {
  const leadRoles = ["lead", "responsible_adult", "shift_lead"];

  const lead = signups.find((s) => leadRoles.includes(s.role?.toLowerCase() || ""));

  if (lead) {
    return { hasLead: true, leadName: lead.member_name };
  }

  return { hasLead: false, leadName: null };
}

export interface DietaryBadge {
  emoji: string;
  label: string;
}

/**
 * Maps dietary restriction strings to visual badges.
 * Per NotebookLM: 🥬 Vegan, 🍞 GF (gluten-free)
 */
export function getDietaryBadges(dietaryRestrictions: string[] | null): DietaryBadge[] {
  if (!dietaryRestrictions || dietaryRestrictions.length === 0) {
    return [];
  }

  const badges: DietaryBadge[] = [];

  for (const restriction of dietaryRestrictions) {
    const lower = restriction.toLowerCase();

    if (lower === "vegan") {
      badges.push({ emoji: "", label: "Vegan" });
    } else if (lower === "vegetarian") {
      badges.push({ emoji: "", label: "Vegetarian" });
    } else if (lower.includes("gluten")) {
      badges.push({ emoji: "", label: "GF" });
    } else {
      badges.push({ emoji: "", label: restriction });
    }
  }

  return badges;
}

export interface EventMarker {
  emoji: string;
  title: string;
  category: string;
}

export interface ImportantDate {
  date: string;
  title: string;
  category: string | null;
}

/**
 * Returns event markers for a given date.
 * Per NotebookLM: Show Event Markers (Waffolympics, Fancy Dinner, Build/Burn week)
 */
export function getEventMarkers(date: string, events: ImportantDate[]): EventMarker[] {
  const matchingEvents = events.filter((e) => e.date === date);

  return matchingEvents.map((event) => {
    const category = event.category?.toLowerCase() || "event";
    const titleLower = event.title.toLowerCase();

    let emoji: string;

    // Category-based emojis
    if (category === "build") {
      emoji = "";
    } else if (category === "strike") {
      emoji = "";
    } else if (titleLower.includes("fancy dinner") || titleLower.includes("dinner")) {
      emoji = "";
    } else if (titleLower.includes("waffolympics") || titleLower.includes("olympics")) {
      emoji = "";
    } else if (titleLower.includes("burn")) {
      emoji = "";
    } else {
      emoji = "";
    }

    return {
      emoji,
      title: event.title,
      category,
    };
  });
}

export interface CapabilityBadge {
  emoji: string;
  label: string;
  capability: string;
}

/**
 * Maps shift capabilities to visual badges.
 * Per NotebookLM: Role Capability Filter (DJ, Lead, Grill Master)
 */
export function getCapabilityBadges(capabilities: string[] | null): CapabilityBadge[] {
  if (!capabilities || capabilities.length === 0) {
    return [];
  }

  const badges: CapabilityBadge[] = [];

  for (const capability of capabilities) {
    const lower = capability.toLowerCase();

    if (lower === "lead") {
      badges.push({ emoji: "", label: "Lead", capability: lower });
    } else if (lower === "grill_master") {
      badges.push({ emoji: "", label: "Grill", capability: lower });
    } else if (lower === "batter_maker") {
      badges.push({ emoji: "", label: "Batter", capability: lower });
    } else if (lower === "dj") {
      badges.push({ emoji: "", label: "DJ", capability: lower });
    } else if (lower === "fluffer") {
      badges.push({ emoji: "", label: "Fluffer", capability: lower });
    }
  }

  return badges;
}
