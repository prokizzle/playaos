import type { ReactNode } from "react";

import Link from "next/link";

import { isEventStatusTransitionAllowed } from "@playa-os/portal-data/contracts/events";
import { Badge, type BadgeTone, Card, PageHeader } from "@playaos/ui-kit";

import { archiveEventAction, publishEventAction } from "../actions";
import type { EventFormStatus } from "../event-form";
import { EventLifecycleActions } from "../event-lifecycle-actions";
import { formatEventDate, loadManagedEvent } from "../manage-event";

const STATUS: Record<EventFormStatus, { label: string; tone: BadgeTone; note: string }> = {
  draft: { label: "Draft", tone: "warning", note: "Only admins can see this event. Publish it to open it to members." },
  published: {
    label: "Published",
    tone: "success",
    note: "Members can see this event. Its URL name, dates and timezone are locked.",
  },
  archived: { label: "Archived", tone: "neutral", note: "This event is read-only and cannot be reopened." },
};

const REGISTRATION: Record<string, string> = {
  open: "Open",
  approval: "Organizer approval",
  invite_only: "Invite only",
};

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-base-content/60 text-sm">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

export default async function EventOverviewPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await loadManagedEvent(eventId);
  const status = event.status as EventFormStatus;
  const presentation = STATUS[status] ?? { label: event.status, tone: "neutral" as const, note: "" };
  const canPublish = status === "draft" && isEventStatusTransitionAllowed(status, "published");
  const canArchive = status !== "archived" && isEventStatusTransitionAllowed(status, "archived");

  return (
    <section className="space-y-6">
      <PageHeader
        actions={
          <>
            <Link className="btn btn-ghost" href="/admin/events" prefetch={false}>
              All events
            </Link>
            <Link className="btn btn-outline" href={`/admin/events/${event.id}/edit`} prefetch={false}>
              {status === "archived" ? "View details" : "Edit event"}
            </Link>
            <Link className="btn btn-outline" href={`/admin/events/${event.id}/requirements`} prefetch={false}>
              Preparation checklist
            </Link>
          </>
        }
        subtitle={event.location ?? undefined}
        title={event.name}
      />

      <Card title="Status">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={presentation.tone}>{presentation.label}</Badge>
            <p className="text-base-content/70 text-sm">{presentation.note}</p>
          </div>
          <EventLifecycleActions
            actions={{ publish: publishEventAction, archive: archiveEventAction }}
            canArchive={canArchive}
            canPublish={canPublish}
            eventId={event.id}
          />
        </div>
      </Card>

      <Card title="Details">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Start date">{formatEventDate(event.startDate)}</Detail>
          <Detail label="End date">{formatEventDate(event.endDate)}</Detail>
          <Detail label="Timezone">{event.timezone ?? "Not set"}</Detail>
          <Detail label="URL name">{event.slug}</Detail>
          <Detail label="Registration">{REGISTRATION[event.registrationMode] ?? event.registrationMode}</Detail>
          <Detail label="Capacity">{event.capacity ?? "No limit"}</Detail>
        </dl>
        {event.description ? <p className="mt-4 whitespace-pre-line">{event.description}</p> : null}
      </Card>

      <Link
        className="link link-primary"
        href={`/admin/events?eventId=${encodeURIComponent(event.id)}`}
        prefetch={false}
      >
        Open participation and finance
      </Link>
    </section>
  );
}
