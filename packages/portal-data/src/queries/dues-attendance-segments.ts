/**
 * PLA-792 (Slice 1): attendance-segmented dues metrics + engagement funnel.
 *
 * Pure functions over member_dues_status rows (which now carry
 * attendance_response via the migration in 20260619120000). Kept dependency-free
 * and DB-free so they're trivially unit-testable; the dues admin page fetches the
 * rows (org + active-year scoped) and feeds them in.
 */

/** The subset of a member_dues_status row these helpers read. */
export interface DuesAttendanceMemberRow {
  attendanceResponse: string | null;
  hasPaidBaseDues: boolean | null;
  totalPaid: string | number | null;
}

export type AttendanceSegmentKey = "attending" | "undecided" | "no_response" | "not_attending";

export interface AttendanceSegment {
  key: AttendanceSegmentKey;
  label: string;
  /** Members in this attendance segment. */
  memberCount: number;
  /** Members in this segment who have paid base dues. */
  paidBaseDues: number;
  /** Dues collected (base + RV add-ons, donations excluded) for this segment. */
  totalCollected: number;
  /** paidBaseDues / memberCount, 0–100 (rounded). */
  paymentRate: number;
}

export interface DuesEngagementFunnelData {
  totalMembers: number;
  /** Members who answered attendance_response = 'attending'. */
  attending: number;
  /** Attending members who have paid base dues. */
  attendingPaidBase: number;
  /** attending / totalMembers, 0–100 (rounded). */
  attendingRate: number;
  /** attendingPaidBase / attending, 0–100 (rounded). */
  attendingPaidRate: number;
}

// Display order: most-engaged first, not-attending last.
const SEGMENT_ORDER: readonly AttendanceSegmentKey[] = ["attending", "undecided", "no_response", "not_attending"];

const SEGMENT_LABELS: Record<AttendanceSegmentKey, string> = {
  attending: "Attending",
  undecided: "Undecided",
  no_response: "No Response",
  not_attending: "Not Attending",
};

function toSegmentKey(response: string | null): AttendanceSegmentKey {
  if (response === "attending" || response === "not_attending" || response === "undecided") {
    return response;
  }
  return "no_response";
}

function percent(numerator: number, denominator: number): number {
  return denominator > 0 ? Math.round((numerator / denominator) * 100) : 0;
}

/** Group members by attendance response, returning one segment per bucket in display order. */
export function computeAttendanceSegments(members: readonly DuesAttendanceMemberRow[]): AttendanceSegment[] {
  const acc: Record<AttendanceSegmentKey, { memberCount: number; paidBaseDues: number; totalCollected: number }> = {
    attending: { memberCount: 0, paidBaseDues: 0, totalCollected: 0 },
    undecided: { memberCount: 0, paidBaseDues: 0, totalCollected: 0 },
    no_response: { memberCount: 0, paidBaseDues: 0, totalCollected: 0 },
    not_attending: { memberCount: 0, paidBaseDues: 0, totalCollected: 0 },
  };

  for (const member of members) {
    const bucket = acc[toSegmentKey(member.attendanceResponse)];
    bucket.memberCount += 1;
    if (member.hasPaidBaseDues) {
      bucket.paidBaseDues += 1;
    }
    bucket.totalCollected += Number(member.totalPaid ?? 0);
  }

  return SEGMENT_ORDER.map((key) => {
    const bucket = acc[key];
    return {
      key,
      label: SEGMENT_LABELS[key],
      memberCount: bucket.memberCount,
      paidBaseDues: bucket.paidBaseDues,
      totalCollected: bucket.totalCollected,
      paymentRate: percent(bucket.paidBaseDues, bucket.memberCount),
    };
  });
}

/** Funnel: all members → confirmed attending → attending and paid base dues. */
export function computeEngagementFunnel(members: readonly DuesAttendanceMemberRow[]): DuesEngagementFunnelData {
  const totalMembers = members.length;
  const attendingMembers = members.filter((m) => m.attendanceResponse === "attending");
  const attending = attendingMembers.length;
  const attendingPaidBase = attendingMembers.filter((m) => m.hasPaidBaseDues).length;

  return {
    totalMembers,
    attending,
    attendingPaidBase,
    attendingRate: percent(attending, totalMembers),
    attendingPaidRate: percent(attendingPaidBase, attending),
  };
}
