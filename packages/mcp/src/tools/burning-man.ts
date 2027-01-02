/** MCP-only official Burning Man reads; no mirror, scheduled work or AI provider. */
import {
  BurningManApiError,
  fetchPlayaRecord,
  fetchPlayaResource,
  type PlayaArt,
  type PlayaCamp,
  type PlayaData,
  type PlayaEvent,
  type PlayaResource,
  type PlayaResources,
} from "@playa-os/shared/playa";

interface Options {
  year: number;
  query?: string;
  limit?: number;
  offset?: number;
}
interface EventOptions extends Options {
  eventType?: string;
  day?: string;
  startHourFrom?: number;
  startHourTo?: number;
}
interface Availability {
  state: "ok" | "not_published";
  source: string;
  fetchedAt: string;
  stale: boolean;
  warnings?: string[];
}
function availability(data: PlayaData<unknown>): Availability {
  return {
    state: data.items.length ? "ok" : "not_published",
    source: data.source,
    fetchedAt: data.fetchedAt,
    stale: data.stale,
  };
}
function matches(query: string | undefined, ...fields: Array<string | null | undefined>): boolean {
  const haystack = fields.filter(Boolean).join(" ").toLocaleLowerCase();
  return (query?.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean) ?? []).every((word) =>
    haystack.includes(word),
  );
}
const localTime = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});
function occurrenceParts(value: string | null): { day: string; hour: number } | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = Object.fromEntries(localTime.formatToParts(date).map(({ type, value }) => [type, value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
function occurrenceMatches(event: PlayaEvent, options: EventOptions): boolean {
  const { day, startHourFrom: from, startHourTo: to } = options;
  if (!day && from === undefined) return true;
  // A dated wrapping window means that evening plus the next calendar morning.
  const nextDay =
    day && from !== undefined && to !== undefined && from > to
      ? new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
      : null;
  return event.occurrence_set.some((occ) => {
    const local = occurrenceParts(occ.start_time);
    if (!local) return false;
    if (nextDay && from !== undefined && to !== undefined) {
      return (local.day === day && local.hour >= from) || (local.day === nextDay && local.hour < to);
    }
    if (day && day !== local.day) return false;
    return (
      from === undefined ||
      to === undefined ||
      (from < to ? local.hour >= from && local.hour < to : local.hour >= from || local.hour < to)
    );
  });
}

function page<T>(items: T[], options: Options, data: PlayaData<unknown>) {
  const offset = options.offset ?? 0;
  const limit = options.limit ?? 50;
  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    nextOffset: offset + limit < items.length ? offset + limit : null,
    availability: availability(data),
  };
}
export async function listBmEvents(options: EventOptions) {
  const [eventResult, campResult, artResult] = await Promise.allSettled([
    fetchPlayaResource("event", options.year),
    options.year >= 2015 ? fetchPlayaResource("camp", options.year) : null,
    options.year >= 2015 ? fetchPlayaResource("art", options.year) : null,
  ]);
  if (eventResult.status === "rejected") throw eventResult.reason;
  const events = eventResult.value;
  const camps = campResult.status === "fulfilled" ? campResult.value : null;
  const art = artResult.status === "fulfilled" ? artResult.value : null;
  const campNames = new Map((camps?.items ?? []).map((c) => [c.uid, c.name]));
  const artNames = new Map((art?.items ?? []).map((a) => [a.uid, a.name]));
  const items = events.items
    .map((e) => projectEvent(e, campNames, artNames))
    .filter(
      (e, i) =>
        matches(options.query, e.title, e.description, e.hostedByCampName) &&
        (!options.eventType || e.eventType?.label === options.eventType || e.eventType?.abbr === options.eventType) &&
        occurrenceMatches(events.items[i], options),
    )
    .sort((a, b) => a.title.localeCompare(b.title) || a.uid.localeCompare(b.uid));
  const result = page(items, options, events);
  result.availability.warnings = [
    campResult.status === "rejected" ? "Camp names unavailable; host-name keyword matches may be incomplete." : null,
    artResult.status === "rejected" ? "Art names unavailable." : null,
  ].filter((warning): warning is string => warning !== null);
  result.availability.stale ||= Boolean(camps?.stale || art?.stale);
  result.availability.fetchedAt = [
    events.fetchedAt,
    camps?.fetchedAt ?? events.fetchedAt,
    art?.fetchedAt ?? events.fetchedAt,
  ].sort()[0];
  return result;
}
interface ArtOptions extends Options {
  category?: string;
  program?: string;
  guidedTours?: boolean;
  selfGuidedTourMap?: boolean;
  needsVolunteers?: boolean;
}
function projectEvent(e: PlayaEvent, camps = new Map<string, string>(), art = new Map<string, string>()) {
  return {
    uid: e.uid,
    year: e.year,
    title: e.title,
    description: e.description ?? null,
    eventId: e.event_id ?? null,
    slug: e.slug ?? null,
    printDescription: e.print_description ?? null,
    eventType: e.event_type ?? null,
    occurrenceSet: e.occurrence_set,
    allDay: e.all_day ?? false,
    otherLocation: e.other_location ?? null,
    checkLocation: e.check_location ?? false,
    url: e.url ?? null,
    hostedByCamp: e.hosted_by_camp ?? null,
    locatedAtArt: e.located_at_art ?? null,
    hostedByCampName: camps.get(e.hosted_by_camp ?? "") ?? null,
    locatedAtArtName: art.get(e.located_at_art ?? "") ?? null,
  };
}
function projectArt(a: PlayaArt) {
  return {
    uid: a.uid,
    year: a.year,
    name: a.name,
    artist: a.artist ?? null,
    hometown: a.hometown ?? null,
    description: a.description ?? null,
    category: a.category ?? null,
    program: a.program ?? null,
    guidedTours: a.guided_tours ?? false,
    selfGuidedTourMap: a.self_guided_tour_map ?? false,
    needsVolunteers: a.needs_volunteers ?? false,
    donationLink: a.donation_link ?? null,
    location: a.location ?? null,
    locationString: a.location_string ?? null,
    images: a.images ?? [],
    url: a.url ?? null,
  };
}
function projectCamp(c: PlayaCamp) {
  return {
    uid: c.uid,
    year: c.year,
    name: c.name,
    description: c.description ?? null,
    hometown: c.hometown ?? null,
    location: c.location ?? null,
    landmark: c.landmark ?? null,
    images: c.images ?? [],
    locationString: c.location_string ?? null,
    acceptingCampers: c.accepting_campers ?? false,
    url: c.url ?? null,
  };
}
function projectVehicle(v: PlayaResources["mv"]) {
  return {
    uid: v.uid,
    year: v.year,
    name: v.name,
    artist: v.artist ?? null,
    description: v.description ?? null,
    hometown: v.hometown ?? null,
    url: v.url ?? null,
    donationLink: v.donation_link ?? null,
    images: v.images ?? [],
    tags: v.tags,
  };
}
export async function listBmArt(options: ArtOptions) {
  const data = await fetchPlayaResource("art", options.year);
  const items = data.items
    .filter(
      (a) =>
        matches(options.query, a.name, a.description, a.artist, a.hometown) &&
        (options.category === undefined || a.category === options.category) &&
        (options.program === undefined || a.program === options.program) &&
        (options.guidedTours === undefined || (a.guided_tours ?? false) === options.guidedTours) &&
        (options.selfGuidedTourMap === undefined || (a.self_guided_tour_map ?? false) === options.selfGuidedTourMap) &&
        (options.needsVolunteers === undefined || (a.needs_volunteers ?? false) === options.needsVolunteers),
    )
    .map(projectArt)
    .sort((a, b) => a.name.localeCompare(b.name) || a.uid.localeCompare(b.uid));
  return page(items, options, data);
}
export async function listBmCamps(options: Options & { acceptingCampersOnly?: boolean }) {
  const data = await fetchPlayaResource("camp", options.year);
  const items = data.items
    .filter(
      (c) =>
        matches(options.query, c.name, c.description, c.hometown) &&
        (!options.acceptingCampersOnly || c.accepting_campers === true),
    )
    .map(projectCamp)
    .sort((a, b) => a.name.localeCompare(b.name) || a.uid.localeCompare(b.uid));
  return page(items, options, data);
}
export async function listBmMutantVehicles(options: Options & { tag?: string }) {
  const data = await fetchPlayaResource("mv", options.year);
  const items = data.items
    .filter(
      (v) =>
        matches(options.query, v.name, v.artist, v.description, v.hometown, ...v.tags) &&
        (options.tag === undefined || v.tags.some((tag) => tag.toLowerCase() === options.tag?.toLowerCase())),
    )
    .map(projectVehicle)
    .sort((a, b) => a.name.localeCompare(b.name) || a.uid.localeCompare(b.uid));
  return page(items, options, data);
}
async function detail<R extends PlayaResource, T>(resource: R, uid: string, project: (item: PlayaResources[R]) => T) {
  const { item, ...status } = await fetchPlayaRecord(resource, uid);
  return { record: item ? project(item) : null, dataStatus: { ...status, state: item ? "ok" : "not_found" } };
}
export async function getBmRecordByUid(resource: PlayaResource, uid: string) {
  switch (resource) {
    case "event":
      return detail(resource, uid, projectEvent);
    case "art":
      return detail(resource, uid, projectArt);
    case "camp":
      return detail(resource, uid, projectCamp);
    case "mv":
      return detail(resource, uid, projectVehicle);
  }
}
export function describeAvailability(state: Availability, resource: string, year: number): string {
  return [
    state.state === "not_published" ? `The official API returned no ${resource} records for ${year}.` : null,
    `${state.stale ? "Stale cached" : "Cached"} official Burning Man data fetched ${state.fetchedAt}.`,
    state.stale ? "Upstream refresh failed; data is at most 24 hours old." : null,
    ...(state.warnings ?? []),
  ]
    .filter(Boolean)
    .join(" ");
}
export async function getBmEventByUid(uid: string, year: number) {
  const result = await listBmEvents({ year, limit: Number.MAX_SAFE_INTEGER });
  const item = result.items.find((e) => e.uid === uid);
  return item ? { ...item, dataStatus: result.availability } : null;
}
export async function getBmArtByUid(uid: string, year: number) {
  const result = await listBmArt({ year, limit: Number.MAX_SAFE_INTEGER });
  const item = result.items.find((e) => e.uid === uid);
  return item ? { ...item, dataStatus: result.availability } : null;
}
/**
 * Every total is for one year, so the numbers stay comparable and hosts match their events. Events are
 * the primary source: an unpublished event year rejects, and the other resources follow its year.
 */
export async function bmPlayaStats(year: number) {
  const warnings: string[] = [];
  const missing = (name: string) => (error: unknown) => {
    const unpublished = error instanceof BurningManApiError && error.status === 404;
    warnings.push(
      unpublished
        ? `${name} totals not published for ${year}; statistics are partial.`
        : `${name} totals unavailable; statistics are partial.`,
    );
    const state = unpublished ? ("not_published" as const) : ("unavailable" as const);
    return { total: null, availability: { state, source: "https://api.burningman.org" } };
  };
  const [events, camps, art, vehicles] = await Promise.all([
    listBmEvents({ year, limit: Number.MAX_SAFE_INTEGER }),
    year >= 2015 ? listBmCamps({ year }).catch(missing("Camp")) : null,
    year >= 2015 ? listBmArt({ year }).catch(missing("Art")) : null,
    year >= 2026 ? listBmMutantVehicles({ year }).catch(missing("Mutant vehicle")) : null,
  ]);
  const types = new Map<string, number>();
  const hours = new Map<number, number>();
  const hosts = new Map<string, { name: string; events: number }>();
  const raw = await fetchPlayaResource("event", year);
  const eventHosts = new Map(events.items.map((event) => [event.uid, event.hostedByCampName]));
  for (const event of raw.items) {
    if (event.event_type?.label) types.set(event.event_type.label, (types.get(event.event_type.label) ?? 0) + 1);
    for (const occurrence of event.occurrence_set) {
      const local = occurrenceParts(occurrence.start_time);
      if (local) hours.set(local.hour, (hours.get(local.hour) ?? 0) + 1);
    }
    const name = eventHosts.get(event.uid);
    if (event.hosted_by_camp && name) {
      const host = hosts.get(event.hosted_by_camp) ?? { name, events: 0 };
      host.events++;
      hosts.set(event.hosted_by_camp, host);
    }
  }
  return {
    year,
    totals: {
      events: events.total,
      camps: camps?.total ?? null,
      art: art?.total ?? null,
      mutantVehicles: vehicles?.total ?? null,
    },
    dataStatus: {
      events: events.availability,
      camps: camps?.availability ?? { state: "unsupported_year" },
      art: art?.availability ?? { state: "unsupported_year" },
      mutantVehicles: vehicles?.availability ?? { state: "unsupported_year" },
    },
    eventTypes: [...types].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    startHours: [...hours].map(([hour, count]) => ({ hour, count })).sort((a, b) => a.hour - b.hour),
    topHostCamps: [...hosts.values()].sort((a, b) => b.events - a.events || a.name.localeCompare(b.name)).slice(0, 10),
    availability: { ...events.availability, warnings: [...(events.availability.warnings ?? []), ...warnings.sort()] },
  };
}
