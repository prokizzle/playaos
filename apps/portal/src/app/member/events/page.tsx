import Link from "next/link";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { listRegisterableEvents } from "@playa-os/portal-data/members/event-registration";
import { Badge, Card, PageHeader } from "@playaos/ui-kit";

import { formatEventDates, PARTICIPATION_STATUS_LABELS } from "@/lib/event-format";

/** Published events the volunteer can register for, plus archived ones shown read-only. */
export default async function MemberEventsPage() {
  const { orgId, profileId } = await requireOrgContext();
  const events = await listRegisterableEvents(orgId, profileId);

  return (
    <section className="space-y-6">
      <PageHeader title="Events" subtitle="Register for events and get ready with each event's checklist." />
      {events.length === 0 ? (
        <Card title="No events yet">
          <p className="text-base-content/70">When organizers publish an event, it shows up here.</p>
        </Card>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {events.map((event) => {
            const status = event.participationStatus ? PARTICIPATION_STATUS_LABELS[event.participationStatus] : null;
            return (
              <li key={event.id}>
                <Card title={event.name}>
                  <div className="space-y-3">
                    <p className="text-base-content/70 text-sm">
                      {formatEventDates(event.startDate, event.endDate)}
                      {event.location ? ` · ${event.location}` : ""}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {status ? (
                        <Badge tone={status.tone}>{status.label}</Badge>
                      ) : (
                        <Badge tone="ghost">Not registered</Badge>
                      )}
                      {event.status === "archived" && <Badge tone="neutral">Archived · read-only</Badge>}
                    </div>
                    <Link
                      className="link link-primary"
                      href={`/member/events/${event.id}`}
                      prefetch={false}
                      aria-label={`View event ${event.name}`}
                    >
                      View event
                    </Link>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
