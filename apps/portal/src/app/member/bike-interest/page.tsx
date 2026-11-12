import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getEventCampYear, resolveEventScope } from "@playa-os/portal-data/org/event-scope";
import { Card, PageHeader } from "@playaos/ui-kit";

const EVENT_ID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const YEAR_PATTERN = /^\d{4}$/;
const PROFILE = "/member/profile";
const SECTION = "#bike-rental";

type Query = Record<string, string | string[] | undefined>;

/** One value for `key` when it matches `pattern`; a repeated or malformed value is dropped. */
function single(query: Query, key: string, pattern: RegExp): string | undefined {
  const value = query[key];
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

/**
 * The event a year-only (annual) nudge stands for: the year's sole event, and only when that event's
 * camp year is the nudge year (an event starting in 2028 can belong to camp year 2027). Undefined for
 * an event-less year, several events, another camp year or an invalid year.
 */
async function yearEventId(year: number): Promise<string | undefined> {
  const { orgId } = await requireOrgContext();
  const resolution = await resolveEventScope({ orgId, year });
  if (resolution.status !== "event") return undefined;
  return (await getEventCampYear(orgId, resolution.event)) === year ? resolution.event.id : undefined;
}

/**
 * The bike-interest nudge email links to /member/bike-interest on the camp origin (playa-0i3qp.11.108).
 * The portal keeps bike interest in the profile's Bike Rental section, so an event nudge, or a year
 * nudge that resolves to one event of that camp year, redirects there with that event's ID. Any other
 * link renders a notice here with no form. The profile reads no `?year=`, so the member opens it and
 * picks their scope in the normal shell. An explicit annual-year selection is playa-0i3qp.11.124.
 */
export default async function BikeInterestPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const eventId = single(query, "eventId", EVENT_ID_PATTERN);
  if (eventId) redirect(`${PROFILE}?eventId=${eventId}${SECTION}`);

  const yearParam = single(query, "year", YEAR_PATTERN);
  const year = yearParam === undefined ? undefined : Number(yearParam);
  const matched = year === undefined ? undefined : await yearEventId(year);
  if (matched) redirect(`${PROFILE}?eventId=${matched}${SECTION}`);

  return (
    <div className="container max-w-2xl py-8">
      <PageHeader title="Bike rental" className="mb-8" />
      <Card title="Choose your event">
        <p>
          {year === undefined
            ? "This link does not name a camp year we can open."
            : `This link is for ${year}, and that year has no single event to open.`}{" "}
          Open your profile, choose your event, and answer the bike rental question there.
        </p>
        <a href={PROFILE} className="link link-primary">
          Go to your profile
        </a>
      </Card>
    </div>
  );
}
