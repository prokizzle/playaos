import { cancelRSVP, submitRSVP } from "./actions";
import { AttendeePreview } from "./attendee-preview";
import { CostBreakdown } from "./cost-breakdown";
import { RSVPForm } from "./rsvp-form";
import { SummerCampHero } from "./summer-camp-hero";
import { SummerCampPitch } from "./summer-camp-pitch";
import type { SummerCampAttendee, SummerCampEvent, SummerCampRSVP } from "./types";

interface PreSignupViewProps {
  event: SummerCampEvent;
  attendees: SummerCampAttendee[];
  existingRsvp: SummerCampRSVP | null;
}

export function PreSignupView({ event, attendees, existingRsvp }: PreSignupViewProps) {
  const isDeadlinePassed = event.registration_deadline && new Date(event.registration_deadline) < new Date();

  return (
    <div className="space-y-6">
      <SummerCampHero event={event} attendeeCount={attendees.length} />

      {event.details_markdown && <SummerCampPitch markdown={event.details_markdown} />}

      {attendees.length > 0 && <AttendeePreview attendees={attendees} />}

      <CostBreakdown event={event} />

      {isDeadlinePassed ? (
        <div className="card border border-warning bg-warning/10">
          <div className="card-body text-center">
            <p className="font-medium">Registration has closed.</p>
            <p className="text-base-content/60 text-sm">
              The deadline was{" "}
              {new Date(event.registration_deadline ?? "").toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
              })}
              .
            </p>
          </div>
        </div>
      ) : (
        <div className="card bg-base-100 shadow" id="rsvp">
          <div className="card-body">
            <h2 className="card-title">RSVP</h2>
            <RSVPForm event={event} existingRsvp={existingRsvp} actions={{ submitRSVP, cancelRSVP }} />
          </div>
        </div>
      )}
    </div>
  );
}
