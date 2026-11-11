import Link from "next/link";
import { redirect } from "next/navigation";

import { getEventFinanceSummary, listEvents } from "@playa-os/db/queries";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import {
  canDecideParticipation,
  listEventRoster,
  PARTICIPATION_DECISIONS,
} from "@playa-os/portal-data/members/event-participation-status";
import { Button, Card, StatCard } from "@playaos/ui-kit";

import { getRequestEventContext } from "@/lib/request-event-context";

import { decideParticipation } from "./actions";
import { ParticipationRoster } from "./participation-roster";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function formatMoney(value: string) {
  const amount = Number(value);
  return Number.isFinite(amount) ? money.format(amount) : "Unavailable";
}

function formatDate(date: string | null) {
  if (!date) return "Date not set";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function NewEventLink() {
  return (
    <Link className="btn btn-primary" href="/admin/events/new" prefetch={false}>
      New event
    </Link>
  );
}

function EventPicker({
  events,
  selectedEventId,
  canManage,
}: {
  events: Awaited<ReturnType<typeof listEvents>>;
  selectedEventId?: string;
  canManage: boolean;
}) {
  if (events.length === 0) {
    return (
      <Card title="No events yet">
        <div className="space-y-4">
          <p>Create an event to start organizing participation and operations for it.</p>
          {canManage ? <NewEventLink /> : null}
        </div>
      </Card>
    );
  }

  if (!selectedEventId) {
    return (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {events.map((event) => (
          <Card key={event.id} title={event.name}>
            <div className="space-y-3">
              <p className="text-base-content/70 text-sm">
                {formatDate(event.startDate)} – {formatDate(event.endDate)}
              </p>
              <p className="text-sm">{event.status}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                <Link
                  className="link link-primary"
                  href={`/admin/events?eventId=${encodeURIComponent(event.id)}`}
                  prefetch={false}
                >
                  Open event workspace
                </Link>
                {canManage ? (
                  <Link
                    aria-label={`Manage ${event.name}`}
                    className="link"
                    href={`/admin/events/${encodeURIComponent(event.id)}`}
                    prefetch={false}
                  >
                    Manage event
                  </Link>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <Card title="Event selection">
      <form action="/admin/events" className="flex flex-wrap items-end gap-3" method="get">
        <label className="form-control min-w-64 flex-1">
          <span className="label-text mb-1">Selected event</span>
          <select className="select select-bordered w-full" defaultValue={selectedEventId} name="eventId">
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name} · {event.startDate?.slice(0, 4) ?? "Dates not set"}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="primary">
          Switch event
        </Button>
        <Link className="btn btn-ghost" href="/admin/events?eventId=" prefetch={false}>
          Clear selection
        </Link>
      </form>
    </Card>
  );
}

export default async function AdminEventsPage() {
  if (!(await hasAdminRole("finance"))) {
    redirect("/admin");
  }
  const auth = await requireAdminContext();
  const isFullAdmin = auth.role === "admin" || auth.role === "super_admin";
  const event = await getRequestEventContext(
    { orgId: auth.orgId, profileId: auth.profileId, role: auth.role },
    isFullAdmin ? "manage" : "read_description",
    { allowEvent: (selectedEvent) => isFullAdmin || selectedEvent.status === "published" },
  );
  const allEvents = await listEvents(auth.orgId);
  const events = isFullAdmin ? allEvents : allEvents.filter((candidate) => candidate.status === "published");

  if (!event) {
    return (
      <section className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h1 className="font-semibold text-2xl">Events</h1>
            <p className="text-base-content/70">Choose an event to see its participation and finance.</p>
          </div>
          {isFullAdmin && events.length > 0 ? <NewEventLink /> : null}
        </header>
        <EventPicker canManage={isFullAdmin} events={events} />
      </section>
    );
  }

  const [summary, roster] = await Promise.all([
    getEventFinanceSummary(auth.orgId, event.id),
    // Deciding participation is event management: scoped finance admins see totals only.
    isFullAdmin ? listEventRoster(auth.orgId, event.id) : Promise.resolve(null),
  ]);
  if (!summary) throw new Error(`Event finance summary is unavailable for ${event.id}`);

  return (
    <section className="space-y-6">
      <header className="space-y-2">
        <p className="font-medium text-primary text-sm uppercase tracking-wide">Event workspace</p>
        <h1 className="font-semibold text-2xl">{event.name}</h1>
        <p className="text-base-content/70">
          {formatDate(event.startDate)} – {formatDate(event.endDate)}
          {event.location ? ` · ${event.location}` : ""}
        </p>
        {isFullAdmin ? (
          <div className="flex flex-wrap gap-2 pt-2">
            <Link
              className="btn btn-outline btn-sm"
              href={`/admin/events/${encodeURIComponent(event.id)}`}
              prefetch={false}
            >
              Manage event
            </Link>
            <Link className="btn btn-ghost btn-sm" href="/admin/events/new" prefetch={false}>
              New event
            </Link>
          </div>
        ) : null}
      </header>

      <EventPicker canManage={isFullAdmin} events={events} selectedEventId={event.id} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Confirmed participants" value={String(summary.confirmedParticipants)} />
        <StatCard label="Planning to attend" value={String(summary.attendingParticipants)} />
        <StatCard label="Dues collected" value={formatMoney(summary.duesCollected)} />
        <StatCard label="Payments collected" value={String(summary.duesPaymentCount)} />
        <StatCard label="Budget remaining" value={formatMoney(summary.budgetRemaining)} />
        <StatCard label="Vendor outstanding" value={formatMoney(summary.vendorOutstanding)} />
      </div>

      {roster ? (
        <ParticipationRoster
          actions={{ decide: decideParticipation }}
          eventId={event.id}
          rows={roster.map((row) => ({
            id: row.id,
            name: row.name,
            email: row.email,
            status: row.status,
            decisions: PARTICIPATION_DECISIONS.filter((decision) => canDecideParticipation(row.status, decision)),
          }))}
        />
      ) : null}
    </section>
  );
}
