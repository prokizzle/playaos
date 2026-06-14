/**
 * Pure utility functions for shift management.
 * These are exported separately from actions.ts so client components can import them.
 */

import { validateShiftAssignment } from "@playa-os/shared/shifts";

export { validateShiftAssignment };

interface ShiftTime {
  shift_date: string;
  start_time: string;
  end_time: string;
}

interface SignupWithRole {
  role: string;
  member_name: string;
}

export interface ShiftSignupForQuota {
  shift_type_name: string;
  status: string;
  /** When set (from shift_types.quota_category), used for quota; otherwise fallback to name matching. */
  quota_category?: "waffle" | "dinner" | null;
}

/** Fallback: shift type names that count as service when quota_category is not provided. */
const SERVICE_SHIFT_TYPES_FALLBACK = ["Service", "Kitchen Service", "Kitchen"];

/** Fallback: shift type names that count as dinner when quota_category is not provided. */
const DINNER_SHIFT_TYPES_FALLBACK = ["Dinner Prep", "Dinner Serving", "Dinner Cleanup", "Dinner", "Cooking", "Serving"];

/**
 * Returns the profile IDs of occupants who are unavailable for a shift date based
 * on their travel dates. An empty array means everyone is available.
 */
export function findUnavailableProfileIds(
  occupants: Array<{ userId: string; profileId: string }>,
  campYearMap: Map<string, { arrival_date: string | null; departure_date: string | null }>,
  shiftDate: string,
): string[] {
  const unavailable: string[] = [];
  for (const a of occupants) {
    const dates = campYearMap.get(a.userId);
    const result = validateShiftAssignment(shiftDate, {
      arrival_date: dates?.arrival_date ?? null,
      departure_date: dates?.departure_date ?? null,
    });
    if (!result.valid) unavailable.push(a.profileId);
  }
  return unavailable;
}

/**
 * Calculates a member's shift quota status.
 * Shift expectations vary by camp (e.g. 1 kitchen + 1 dinner shift when camp offers meals).
 */
export function getMemberShiftQuotaStatus(signups: ShiftSignupForQuota[]): {
  serviceComplete: boolean;
  dinnerComplete: boolean;
  status: "complete" | "incomplete" | "none";
  serviceCount: number;
  dinnerCount: number;
} {
  // Only count confirmed signups (not cancelled)
  const confirmedSignups = signups.filter((s) => s.status !== "cancelled");

  const serviceCount = confirmedSignups.filter((s) => {
    if (s.quota_category === "waffle") return true;
    if (s.quota_category != null) return false;
    return SERVICE_SHIFT_TYPES_FALLBACK.some((type) => s.shift_type_name.toLowerCase().includes(type.toLowerCase()));
  }).length;

  const dinnerCount = confirmedSignups.filter((s) => {
    if (s.quota_category === "dinner") return true;
    if (s.quota_category != null) return false;
    return DINNER_SHIFT_TYPES_FALLBACK.some((type) => s.shift_type_name.toLowerCase().includes(type.toLowerCase()));
  }).length;

  const serviceComplete = serviceCount >= 1;
  const dinnerComplete = dinnerCount >= 1;

  let status: "complete" | "incomplete" | "none";
  if (serviceComplete && dinnerComplete) {
    status = "complete";
  } else if (serviceCount === 0 && dinnerCount === 0) {
    status = "none";
  } else {
    status = "incomplete";
  }

  return {
    serviceComplete,
    dinnerComplete,
    status,
    serviceCount,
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

/** Default lead role slugs when shift_roles is not available (e.g. client-side). */
export const DEFAULT_LEAD_ROLE_SLUGS = ["lead", "responsible_adult", "shift_lead"];

/**
 * Checks if a shift has at least one lead/responsible adult assigned.
 * Per NotebookLM: Every shift requires at least one assigned Lead/Responsible Adult.
 * Pass leadSlugs from getLeadRoleSlugs() when server-side for configurable roles.
 */
export function checkResponsibleAdultRequirement(
  signups: SignupWithRole[],
  leadSlugs?: string[],
): { hasLead: true; leadName: string } | { hasLead: false; leadName: null } {
  const roles = leadSlugs ?? DEFAULT_LEAD_ROLE_SLUGS;
  const lead = signups.find((s) => roles.includes(s.role?.toLowerCase() || ""));

  if (lead) {
    return { hasLead: true, leadName: lead.member_name };
  }

  return { hasLead: false, leadName: null };
}

export interface DietaryBadge {
  emoji: string;
  label: string;
}

const DIETARY_BADGE_MAP: Array<{ match: (lower: string) => boolean; emoji: string; label: (raw: string) => string }> = [
  { match: (l) => l === "vegan", emoji: "", label: () => "Vegan" },
  { match: (l) => l === "vegetarian", emoji: "", label: () => "Vegetarian" },
  { match: (l) => l.includes("gluten"), emoji: "", label: () => "GF" },
];

/**
 * Maps dietary restriction strings to visual badges.
 * Emoji values are currently empty strings (pending icon/emoji implementation).
 */
export function getDietaryBadges(dietaryRestrictions: string[] | null): DietaryBadge[] {
  if (!dietaryRestrictions || dietaryRestrictions.length === 0) return [];

  return dietaryRestrictions.map((restriction) => {
    const lower = restriction.toLowerCase();
    const entry = DIETARY_BADGE_MAP.find((e) => e.match(lower));
    return entry ? { emoji: entry.emoji, label: entry.label(restriction) } : { emoji: "", label: restriction };
  });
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

const EVENT_CATEGORY_EMOJI: Record<string, string> = {
  build: "",
  strike: "",
};

const EVENT_TITLE_EMOJI: Array<{ keywords: string[]; emoji: string }> = [
  { keywords: ["fancy dinner", "dinner"], emoji: "" },
  { keywords: ["camp events", "camp games", "olympics"], emoji: "" },
  { keywords: ["burn"], emoji: "" },
];

const EVENT_EMOJI_DEFAULT = "";

function resolveEventEmoji(category: string, titleLower: string): string {
  if (Object.hasOwn(EVENT_CATEGORY_EMOJI, category)) return EVENT_CATEGORY_EMOJI[category];
  const match = EVENT_TITLE_EMOJI.find((e) => e.keywords.some((kw) => titleLower.includes(kw)));
  return match?.emoji ?? EVENT_EMOJI_DEFAULT;
}

/**
 * Returns event markers for a given date.
 * Show event markers (camp events, dinner, build/burn week).
 */
export function getEventMarkers(date: string, events: ImportantDate[]): EventMarker[] {
  return events
    .filter((e) => e.date === date)
    .map((event) => {
      const category = event.category?.toLowerCase() || "event";
      return {
        emoji: resolveEventEmoji(category, event.title.toLowerCase()),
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

const CAPABILITY_BADGE_MAP: Record<string, { emoji: string; label: string }> = {
  lead: { emoji: "", label: "Lead" },
  grill_master: { emoji: "", label: "Grill" },
  batter_maker: { emoji: "", label: "Batter" },
  dj: { emoji: "", label: "DJ" },
  fluffer: { emoji: "", label: "Fluffer" },
};

/**
 * Maps shift capabilities to visual badges.
 * Per NotebookLM: Role Capability Filter (DJ, Lead, Grill Master)
 */
export function getCapabilityBadges(capabilities: string[] | null): CapabilityBadge[] {
  if (!capabilities || capabilities.length === 0) return [];

  return capabilities.flatMap((capability) => {
    const entry = CAPABILITY_BADGE_MAP[capability.toLowerCase()];
    return entry ? [{ emoji: entry.emoji, label: entry.label, capability: capability.toLowerCase() }] : [];
  });
}
