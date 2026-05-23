import Link from "next/link";

import { Calendar, Check } from "lucide-react";

interface MeetingSummary {
  id: string;
  title: string;
  is_mandatory: boolean;
  earliest_date: string;
  has_rsvped: boolean;
}

interface UpcomingMeetingsWidgetProps {
  meetings: MeetingSummary[];
}

export function UpcomingMeetingsWidget({ meetings }: UpcomingMeetingsWidgetProps) {
  if (meetings.length === 0) return null;

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title flex items-center gap-2 text-base">
            <Calendar className="h-5 w-5 text-primary" />
            Upcoming Meetings
          </h2>
          <Link href="/member/meetings" className="link link-primary text-sm">
            View all
          </Link>
        </div>

        <div className="mt-2 space-y-2">
          {meetings.map((meeting) => (
            <div key={meeting.id} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
              <div>
                <span className="text-sm">{meeting.title}</span>
                <p className="text-base-content/50 text-xs">
                  {new Date(meeting.earliest_date).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {meeting.is_mandatory && <span className="badge badge-error badge-xs">Required</span>}
                {meeting.has_rsvped ? (
                  <span className="badge badge-success badge-xs gap-1">
                    <Check className="h-2.5 w-2.5" />
                    RSVPed
                  </span>
                ) : (
                  <Link href="/member/meetings" className="badge badge-outline badge-xs">
                    RSVP
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
