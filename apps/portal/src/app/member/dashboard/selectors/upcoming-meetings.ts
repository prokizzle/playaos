export interface MeetingRow {
  id: string;
  title: string;
  isMandatory: boolean;
  targetGroup: string;
  startsAt: string | null;
}

export interface UpcomingMeeting {
  id: string;
  title: string;
  is_mandatory: boolean;
  earliest_date: string;
  has_rsvped: boolean;
}

interface Input {
  rows: MeetingRow[];
  rsvpedMeetingIds: Set<string>;
  isAdmin: boolean;
  now: Date;
  limit?: number;
}

/**
 * Collapse the flat `meetings ⋈ meeting_date_options` rows into per-meeting
 * records, drop meetings whose date options are all in the past, and apply
 * `targetGroup` visibility. Sorted by earliest upcoming option, then sliced.
 */
export function aggregateUpcomingMeetings({
  rows,
  rsvpedMeetingIds,
  isAdmin,
  now,
  limit = 3,
}: Input): UpcomingMeeting[] {
  const byId = new Map<
    string,
    { id: string; title: string; isMandatory: boolean; targetGroup: string; startsAts: string[] }
  >();

  for (const row of rows) {
    if (!byId.has(row.id)) {
      byId.set(row.id, {
        id: row.id,
        title: row.title,
        isMandatory: row.isMandatory,
        targetGroup: row.targetGroup,
        startsAts: [],
      });
    }
    if (row.startsAt) byId.get(row.id)?.startsAts.push(row.startsAt);
  }

  return (
    Array.from(byId.values())
      .filter((m) => {
        if (m.targetGroup === "admins") return isAdmin;
        return true;
      })
      .map((m) => {
        // Earliest UPCOMING option (not just earliest of all); a meeting whose
        // first option is in the past should advertise its next one.
        const upcoming = m.startsAts.filter((s) => new Date(s) >= now).sort();
        return {
          id: m.id,
          title: m.title,
          is_mandatory: m.isMandatory,
          earliest_date: upcoming[0] ?? "",
          has_rsvped: rsvpedMeetingIds.has(m.id),
        };
      })
      .filter((m) => m.earliest_date !== "")
      // Sort by soonest first, THEN slice — slicing before sort returned an
      // arbitrary subset rather than the next-up N.
      .sort((a, b) => a.earliest_date.localeCompare(b.earliest_date))
      .slice(0, limit)
  );
}
