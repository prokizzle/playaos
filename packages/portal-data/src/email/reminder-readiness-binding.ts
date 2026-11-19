/**
 * Which weekly reminders chase the readiness report, and which are named nudges outside it (PLA-1227).
 *
 * The readiness report (`fetchEventMemberReadiness`) is the camp's one idea of "not ready". A reminder
 * type that chases a readiness item selects its recipients from that set, by gate requirement id, so
 * the weekly email can never drift from the report. Everything a reminder sends that readiness does
 * not cover is listed in {@link EXEMPT_REMINDER_TYPES} with its reason: kept, but never a second
 * readiness engine.
 */

import type { MemberReadiness } from "../gates/bulk";
import type { ReminderType } from "../settings/reminder-settings";

/**
 * Reminder types bound to readiness, with the gate requirement ids they chase. `null` binds the
 * whole report: a member is a recipient while any readiness item is outstanding.
 */
export const READINESS_BOUND_REQUIREMENTS = {
  onboarding: null,
  payment: ["dues", "rv_fees"],
  documents: ["waiver"],
  logistics_undecided: ["arrival", "departure", "transport"],
} as const satisfies Partial<Record<ReminderType, readonly string[] | null>>;

export type ReadinessBoundReminderType = keyof typeof READINESS_BOUND_REQUIREMENTS;

export interface ExemptReminderNudge {
  /** The nudge's name. Equal to `type` when the whole reminder type is exempt. */
  nudge: string;
  type: ReminderType;
  reason: string;
}

/** Reminders that readiness does not cover, each with why it still sends. */
export const EXEMPT_REMINDER_TYPES: readonly ExemptReminderNudge[] = [
  {
    nudge: "payment_balance",
    type: "payment",
    reason:
      "A balance left after a base payment: readiness counts any base payment as paid (sliding scale), but fixed dues still owe the rest.",
  },
  {
    nudge: "documents_other_required",
    type: "documents",
    reason: "Required event documents other than the waiver, due within 7 days: readiness checks only the waiver.",
  },
  {
    nudge: "logistics_bike_rental",
    type: "logistics_undecided",
    reason: "Bike rental interest is a camp planning answer, not a readiness item.",
  },
  {
    nudge: "logistics_cook_clean",
    type: "logistics_undecided",
    reason: "Cook/clean preference is a camp planning answer, not a readiness item.",
  },
  { nudge: "photo_avatar", type: "photo_avatar", reason: "Directory photos are profile-wide and not readiness items." },
  {
    nudge: "photo_fullsize",
    type: "photo_fullsize",
    reason: "Directory photos are profile-wide and not readiness items.",
  },
  {
    nudge: "attendance_nudge",
    type: "attendance_nudge",
    reason: "Asks undecided members to answer attendance; readiness only covers participants who already answered.",
  },
];

/** True when `type` selects recipients from readiness. */
export function isReadinessBound(type: ReminderType): type is ReadinessBoundReminderType {
  return Object.hasOwn(READINESS_BOUND_REQUIREMENTS, type);
}

/** Gate requirement ids readiness reports incomplete for `member`. */
const READINESS_GATES = ["active", "profile", "shift", "shelter", "admin"] as const;

export function incompleteRequirementIds(member: MemberReadiness): Set<string> {
  const ids = new Set<string>();
  for (const gate of READINESS_GATES.map((name) => member.gateResults[name])) {
    for (const requirement of gate.requirements) if (requirement.status !== "complete") ids.add(requirement.id);
  }
  return ids;
}

/**
 * The readiness members a bound reminder type chases: those with one of its requirements incomplete
 * (any outstanding readiness item for `onboarding`). The same set the readiness report shows as not ready.
 */
export function readinessBoundMembers(type: ReadinessBoundReminderType, members: readonly MemberReadiness[]) {
  const required = READINESS_BOUND_REQUIREMENTS[type];
  if (required === null) return members.filter((m) => m.readinessPercent < 100);
  return members.filter((m) => {
    const incomplete = incompleteRequirementIds(m);
    return required.some((id) => incomplete.has(id));
  });
}
