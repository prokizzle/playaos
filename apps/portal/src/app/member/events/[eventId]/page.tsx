import Link from "next/link";
import { notFound } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getMemberEventChecklist, PREPARATION_CHECKLIST_NOTICE } from "@playa-os/portal-data/members/event-checklist";
import { getRegisterableEvent, type RegisterableEventDetail } from "@playa-os/portal-data/members/event-registration";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { Badge, Card, PageHeader } from "@playaos/ui-kit";

import { formatEventDates, formatEventTimestamp } from "@/lib/event-format";

import { cancelEventRegistrationAction, completeChecklistItemAction, registerForEventAction } from "../actions";
import { PreparationChecklist } from "./preparation-checklist";
import { RegistrationControls } from "./registration-controls";

/** Draft, unknown and other-org events read as 404, the same as a malformed id. */
async function loadEvent(orgId: string, profileId: string, eventId: string): Promise<RegisterableEventDetail> {
  try {
    return await getRegisterableEvent(orgId, profileId, eventId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
}

const MODE_COPY: Record<string, string> = {
  open: "Open registration: you are confirmed right away while seats remain.",
  approval: "Registration needs organizer approval.",
  invite_only: "Invite-only: organizers add volunteers.",
};

function RegistrationDetails({ event }: { event: RegisterableEventDetail }) {
  const seats =
    event.capacity === null ? "No seat limit" : `${event.confirmedCount} of ${event.capacity} seats confirmed`;
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
      <dt className="text-base-content/60">How to join</dt>
      <dd>{MODE_COPY[event.registrationMode] ?? event.registrationMode}</dd>
      <dt className="text-base-content/60">Seats</dt>
      <dd>{seats}</dd>
      {event.registrationOpensAt && (
        <>
          <dt className="text-base-content/60">Registration opens</dt>
          <dd>{formatEventTimestamp(event.registrationOpensAt, event.timezone)}</dd>
        </>
      )}
      {event.registrationClosesAt && (
        <>
          <dt className="text-base-content/60">Registration closes</dt>
          <dd>{formatEventTimestamp(event.registrationClosesAt, event.timezone)}</dd>
        </>
      )}
    </dl>
  );
}

export default async function MemberEventPage(props: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await props.params;
  const { orgId, profileId } = await requireOrgContext();
  const event = await loadEvent(orgId, profileId, eventId);
  const checklist = await getMemberEventChecklist(orgId, profileId, event.id);
  const archived = event.status === "archived";

  const completedLabels = Object.fromEntries(
    (checklist?.items ?? []).flatMap((item) =>
      item.completedAt ? [[item.id, formatEventTimestamp(item.completedAt, event.timezone)]] : [],
    ),
  );

  return (
    <section className="space-y-6">
      <Link className="link link-hover text-sm" href="/member/events">
        ← All events
      </Link>
      <PageHeader
        title={event.name}
        subtitle={
          <>
            {formatEventDates(event.startDate, event.endDate)}
            {event.location ? ` · ${event.location}` : ""}
            {event.timezone ? ` · Times shown in ${event.timezone}` : ""}
          </>
        }
        actions={archived ? <Badge tone="neutral">Archived · read-only</Badge> : undefined}
      />

      {event.description && (
        <Card title="About this event">
          <p className="whitespace-pre-line">{event.description}</p>
        </Card>
      )}

      <Card title="Registration">
        <div className="space-y-4">
          <RegistrationDetails event={event} />
          <RegistrationControls
            eventId={event.id}
            participationStatus={event.participationStatus}
            outcome={event.outcome}
            actions={{ register: registerForEventAction, cancel: cancelEventRegistrationAction }}
          />
        </div>
      </Card>

      {checklist && (
        <Card title="Preparation checklist">
          <PreparationChecklist
            items={checklist.items}
            notice={PREPARATION_CHECKLIST_NOTICE}
            readOnly={checklist.readOnly}
            completedLabels={completedLabels}
            // A bound server action: the client cannot change which event the item belongs to.
            actions={{ complete: completeChecklistItemAction.bind(null, event.id) }}
          />
        </Card>
      )}
    </section>
  );
}
