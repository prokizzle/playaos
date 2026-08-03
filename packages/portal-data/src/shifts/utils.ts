/**
 * Pure utility functions for shift management.
 * These are exported separately from actions.ts so client components can import them.
 */

import { validateShiftAssignment } from "@playa-os/shared/shifts";

import { countsTowardShiftQuota } from "../contracts/shift-signup";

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
}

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

export interface ShiftQuotaStatus {
  totalCompleted: number;
  required: number;
  isComplete: boolean;
  status: "complete" | "incomplete" | "none";
  completedShiftTypes: Array<{ typeName: string; count: number }>;
}

/**
 * Calculates a member's shift quota status against the org minimum.
 * @param signups - all signups for this member (any status)
 * @param minRequired - org.minMemberShifts (0 = no minimum enforced)
 */
export function getMemberShiftQuotaStatus(signups: ShiftSignupForQuota[], minRequired: number): ShiftQuotaStatus {
  // Was `status !== "cancelled"` — dead code, since "cancelled" is not one of the
  // four statuses the shift_signups CHECK constraint allows (PLA-372).
  const counted = signups.filter((s) => countsTowardShiftQuota(s.status));

  const countByType = new Map<string, number>();
  for (const s of counted) {
    countByType.set(s.shift_type_name, (countByType.get(s.shift_type_name) ?? 0) + 1);
  }

  const completedShiftTypes = [...countByType.entries()]
    .map(([typeName, count]) => ({ typeName, count }))
    .sort((a, b) => a.typeName.localeCompare(b.typeName));

  const totalCompleted = counted.length;
  const isComplete = minRequired === 0 || totalCompleted >= minRequired;
  const status: ShiftQuotaStatus["status"] = totalCompleted === 0 ? "none" : isComplete ? "complete" : "incomplete";

  return { totalCompleted, required: minRequired, isComplete, status, completedShiftTypes };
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

export interface EventDateBoundsInput {
  date: string;
  endDate: string | null;
  category: string | null;
}

/**
 * Inclusive date bounds for shift creation, derived from the org's `event` important dates.
 * Event rows can be multi-day — the last day lives in `end_date` — so the end bound is the
 * max of `(endDate ?? date)` across event rows. Without this, a single "Gate Opens" row with
 * date=2026-08-30 / end_date=2026-09-07 would cap shift creation at Aug 30 (its first day).
 * ISO `YYYY-MM-DD` strings compare lexicographically = chronologically.
 */
export function getEventDateBounds(dates: EventDateBoundsInput[]): { start: string | null; end: string | null } {
  const events = dates.filter((d) => d.category === "event");
  if (events.length === 0) return { start: null, end: null };

  let start = events[0].date;
  let end = events[0].endDate ?? events[0].date;
  for (const d of events) {
    if (d.date < start) start = d.date;
    const candidateEnd = d.endDate ?? d.date;
    if (candidateEnd > end) end = candidateEnd;
  }
  return { start, end };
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
