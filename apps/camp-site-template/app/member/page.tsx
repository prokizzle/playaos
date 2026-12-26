import type { MemberDashboard } from "@playaos/api-client";
import { Card, PageHeader } from "@playaos/ui-kit";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ConfigureNotice, UnavailableNotice } from "@/components/configure-notice";
import { chooseEvent, listPublishedEvents } from "@/lib/camp";
import { readAuthConfig } from "@/lib/config";
import { formatDay } from "@/lib/format";
import { loadDashboard, verifyMember } from "@/lib/member";
import { readSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Members" };

type Params = Promise<{ event?: string | string[] }>;

export default async function MemberPage({ searchParams }: { searchParams: Params }) {
  const auth = readAuthConfig();
  if (!auth.ok) return <ConfigureNotice feature="Member sign-in" missing={auth.missing} />;
  const session = await readSession(auth.config.sessionSecret, (await cookies()).getAll());
  if (!session) redirect("/sign-in?return_to=/member");

  const check = await verifyMember(session.accessToken);
  if (check.status === "signed-out") redirect("/sign-in?return_to=/member&error=auth-failed");
  if (check.status === "unconfigured") return <ConfigureNotice feature="The member area" missing={check.missing} />;
  if (check.status === "unavailable") return <UnavailableNotice message={check.message} />;
  if (check.status === "forbidden") {
    return (
      <Card title="Members only">
        <p>
          {check.reason === "other-camp"
            ? "This account belongs to a different camp."
            : "Your account is not a camp member yet. If you applied, camp leads will be in touch."}
        </p>
        <SignOutButton />
      </Card>
    );
  }

  const requested = (await searchParams).event;
  const events = await listPublishedEvents();
  const selected =
    events.status === "ok" ? chooseEvent(events.data, typeof requested === "string" ? requested : null) : null;
  const dashboard = await loadDashboard(check.client, selected?.id ?? null);

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Welcome${check.member.name ? `, ${check.member.name}` : ""}`}
        subtitle={selected ? selected.name : "Your camp at a glance"}
        actions={<SignOutButton />}
      />
      {events.status === "ok" && events.data.length > 1 ? (
        <EventPicker events={events.data.map(({ id, name }) => ({ id, name }))} selectedId={selected?.id ?? null} />
      ) : null}
      {dashboard.status === "event-required" ? (
        <Card title="Choose an event" subtitle="Your camp runs several events. Pick one to see its details.">
          <EventPicker events={dashboard.candidates} selectedId={null} />
        </Card>
      ) : null}
      {dashboard.status === "unavailable" ? <UnavailableNotice message={dashboard.message} /> : null}
      {dashboard.status === "unconfigured" ? (
        <ConfigureNotice feature="The dashboard" missing={dashboard.missing} />
      ) : null}
      {dashboard.status === "ok" ? <DashboardSummary dashboard={dashboard.data} /> : null}
    </div>
  );
}

function DashboardSummary({ dashboard }: { dashboard: MemberDashboard }) {
  const stats = [
    { label: "Documents to sign", value: dashboard.pendingDocuments.length },
    { label: "Upcoming shifts", value: dashboard.upcomingShiftCount },
    { label: "Shelter", value: dashboard.hasShelterAssignment ? "Assigned" : "Not yet" },
  ];
  return (
    <div className="space-y-6">
      <dl className="grid gap-4 sm:grid-cols-3">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-box border border-base-300 bg-base-100 p-5">
            <dt className="text-sm opacity-70">{stat.label}</dt>
            <dd className="mt-1 font-display text-3xl">{stat.value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Coming up">
          {dashboard.importantDates.length === 0 ? (
            <p className="opacity-70">No dates announced yet.</p>
          ) : (
            <ul className="space-y-2">
              {dashboard.importantDates.map((date) => (
                <li key={date.id} className="flex justify-between gap-4">
                  <span>{date.title}</span>
                  <span className="text-sm opacity-70">{formatDay(date.date)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Meetings">
          {dashboard.upcomingMeetings.length === 0 ? (
            <p className="opacity-70">No meetings scheduled.</p>
          ) : (
            <ul className="space-y-2">
              {dashboard.upcomingMeetings.map((meeting) => (
                <li key={meeting.id} className="flex justify-between gap-4">
                  <span>
                    {meeting.title}
                    {meeting.isMandatory ? <span className="badge badge-sm badge-primary ml-2">Required</span> : null}
                  </span>
                  <span className="text-sm opacity-70">{formatDay(meeting.earliestDate)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <p className="text-sm opacity-70">
        Dues, shifts, documents and everything else live in your camp portal on PlayaOS.
      </p>
    </div>
  );
}

function EventPicker({ events, selectedId }: { events: { id: string; name: string }[]; selectedId: string | null }) {
  return (
    <nav aria-label="Choose an event" className="flex flex-wrap gap-2">
      {events.map((event) => (
        <Link
          key={event.id}
          href={`/member?event=${encodeURIComponent(event.id)}`}
          aria-current={event.id === selectedId ? "page" : undefined}
          className={`btn btn-sm ${event.id === selectedId ? "btn-primary" : "btn-ghost"}`}
        >
          {event.name}
        </Link>
      ))}
    </nav>
  );
}

function SignOutButton() {
  return (
    <form action="/auth/sign-out" method="post">
      <button type="submit" className="btn btn-ghost btn-sm">
        Sign out
      </button>
    </form>
  );
}
