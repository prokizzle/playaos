import Link from "next/link";

import { format, parseISO } from "date-fns";

interface Booking {
  id: string;
  candidateName: string;
  candidateEmail: string;
  startsAt: string;
  endsAt: string;
  applicationId: string;
}

interface UpcomingInterviewsProps {
  bookings: Booking[];
}

export function UpcomingInterviews({ bookings }: UpcomingInterviewsProps) {
  if (bookings.length === 0) {
    return (
      <section className="rounded-lg border border-base-300 bg-base-100 p-6">
        <h2 className="mb-4 font-semibold text-base-content text-lg">Upcoming Interviews</h2>
        <p className="text-base-content/70 text-sm">No upcoming interviews scheduled.</p>
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-base-300 bg-base-100 p-6">
      <h2 className="mb-4 font-semibold text-base-content text-lg">Upcoming Interviews</h2>
      <ul className="divide-y divide-base-300">
        {bookings.map((booking) => {
          const start = parseISO(booking.startsAt);
          const end = parseISO(booking.endsAt);

          return (
            <li key={booking.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
              <div>
                <p className="font-medium text-base-content">{booking.candidateName}</p>
                <p className="text-base-content/70 text-sm">
                  {format(start, "EEEE, MMMM d")} &middot; {format(start, "h:mm a")} &ndash; {format(end, "h:mm a")}
                </p>
              </div>
              <Link href={`/admin/applications/${booking.applicationId}`} className="btn btn-ghost btn-sm text-primary">
                View Application
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
