import { Card, PageHeader } from "@playaos/ui-kit";
import Link from "next/link";

import { ConfigureNotice, UnavailableNotice } from "@/components/configure-notice";
import { chooseEvent, fallbackProfile, getCampProfile, listPublishedEvents } from "@/lib/camp";
import { formatRange } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [profile, events] = await Promise.all([getCampProfile(), listPublishedEvents()]);
  const camp = profile.status === "ok" ? profile.data : fallbackProfile();
  const next = events.status === "ok" ? chooseEvent(events.data, null) : null;

  return (
    <div className="space-y-12">
      <section className="grid items-end gap-8 pt-6 md:grid-cols-[1.4fr_1fr]">
        <div>
          <p className="mb-3 text-sm font-medium uppercase tracking-[0.2em] text-primary">A theme camp</p>
          <PageHeader
            title={camp.name}
            subtitle={camp.tagline ?? "A place to build, cook, dance and look after each other."}
            titleClassName="text-5xl md:text-6xl font-semibold leading-[1.05]"
            subtitleClassName="mt-4 max-w-xl text-lg opacity-80"
          />
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/apply" className="btn btn-primary">
              Apply to join
            </Link>
            <Link href="/events" className="btn btn-ghost">
              See the calendar
            </Link>
          </div>
        </div>
        <Card title="Next up" className="shadow-lg shadow-primary/10" bodyClassName="space-y-2">
          {next ? (
            <>
              <p className="font-display text-2xl">{next.name}</p>
              <p className="opacity-75">{formatRange(next.startDate, next.endDate)}</p>
              <Link href={`/events?event=${encodeURIComponent(next.id)}`} className="link link-primary text-sm">
                Dates and details
              </Link>
            </>
          ) : events.status === "unavailable" ? (
            <UnavailableNotice message={events.message} />
          ) : (
            <p className="opacity-75">No published events yet.</p>
          )}
        </Card>
      </section>

      {profile.status === "unconfigured" ? <ConfigureNotice feature="Camp data" missing={profile.missing} /> : null}
      {profile.status === "unavailable" ? <UnavailableNotice message={profile.message} /> : null}

      {camp.description ? (
        <section className="max-w-2xl">
          <h2 className="mb-3 text-2xl font-semibold">About the camp</h2>
          <p className="whitespace-pre-line leading-relaxed opacity-85">{camp.description}</p>
        </section>
      ) : null}
    </div>
  );
}
