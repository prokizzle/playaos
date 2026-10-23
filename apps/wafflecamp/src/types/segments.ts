/**
 * Single source of truth for broadcast segment keys.
 * Used by: SegmentCounts, SEGMENT_LABELS, segmentIdMap, segmentDefs, getSegmentCounts.
 */
export const SEGMENT_KEYS = [
  "allMembers",
  "admins",
  "unpaidDues",
  "rvFeesOwed",
  "hasntLoggedIn",
  "outstandingRsvp",
  "needsTicket",
  "attendingBuildWeek",
  "attendingSummerCamp",
  "hasUnsignedDocuments",
] as const;

export type SegmentKey = (typeof SEGMENT_KEYS)[number];

/** Segment names displayed in the UI. */
export const SEGMENT_LABELS: Record<SegmentKey, string> = {
  allMembers: "All Members",
  admins: "Admins",
  unpaidDues: "Unpaid Dues",
  rvFeesOwed: "RV Fees Owed",
  hasntLoggedIn: "Hasn't Logged In",
  outstandingRsvp: "Outstanding RSVP",
  needsTicket: "Needs Ticket",
  attendingBuildWeek: "Attending Build Week",
  attendingSummerCamp: "Attending Summer Camp",
  hasUnsignedDocuments: "Has Unsigned Documents",
};

/** Map segment keys to their RESEND_SEGMENT_* env var values. */
export const SEGMENT_ENV_MAP: Record<SegmentKey, string | undefined> = {
  unpaidDues: process.env.RESEND_SEGMENT_UNPAID_DUES?.trim(),
  rvFeesOwed: process.env.RESEND_SEGMENT_RV_FEES_OWED?.trim(),
  admins: process.env.RESEND_SEGMENT_ADMINS?.trim(),
  allMembers: process.env.RESEND_SEGMENT_ALL_MEMBERS?.trim(),
  hasntLoggedIn: process.env.RESEND_SEGMENT_HASNT_LOGGED_IN?.trim(),
  outstandingRsvp: process.env.RESEND_SEGMENT_OUTSTANDING_RSVP?.trim(),
  needsTicket: process.env.RESEND_SEGMENT_NEEDS_TICKET?.trim(),
  attendingBuildWeek: process.env.RESEND_SEGMENT_ATTENDING_BUILD_WEEK?.trim(),
  attendingSummerCamp: process.env.RESEND_SEGMENT_ATTENDING_SUMMER_CAMP?.trim(),
  hasUnsignedDocuments: process.env.RESEND_SEGMENT_HAS_UNSIGNED_DOCUMENTS?.trim(),
};

export type SegmentCounts = Record<SegmentKey, number | null>;
