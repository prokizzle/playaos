/**
 * Pure BM sync helpers — no esm.sh imports so vitest can load them (PLA-990).
 * Row shapes match PLA-989 tables; API field names follow BM OpenAPI 3.1.0.
 */

export type BmResource = "camp" | "art" | "event";

export interface BmSyncMessage {
  resource: BmResource;
  year: number;
  retryCount?: number;
  type?: string;
}

export function parseBmSyncMessage(message: Record<string, unknown>): BmSyncMessage {
  const resource = message.resource;
  const year = message.year;
  if (resource !== "camp" && resource !== "art" && resource !== "event") {
    throw new Error(`Invalid bm_sync resource: ${String(resource)}`);
  }
  if (typeof year !== "number" || !Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new Error(`Invalid bm_sync year: ${String(year)}`);
  }
  return {
    resource,
    year,
    retryCount: typeof message.retryCount === "number" ? message.retryCount : undefined,
    type: typeof message.type === "string" ? message.type : undefined,
  };
}

function asRecord(item: unknown): Record<string, unknown> {
  return item !== null && typeof item === "object" ? (item as Record<string, unknown>) : {};
}

function str(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (v == null) return null;
  return String(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

/** Required-field gate before Zod (keeps bad rows out of the upsert even if Zod is unavailable). */
export function hasRequiredFields(resource: BmResource, item: unknown): boolean {
  const r = asRecord(item);
  if (typeof r.uid !== "string" || !r.uid) return false;
  if (typeof r.year !== "number") return false;
  if (resource === "event") return typeof r.title === "string" && !!r.title;
  return typeof r.name === "string" && !!r.name;
}

export function mapCampRow(item: unknown, syncedAt: string): Record<string, unknown> {
  const r = asRecord(item);
  return {
    uid: r.uid,
    year: r.year,
    name: r.name,
    description: str(r.description),
    hometown: str(r.hometown),
    landmark: str(r.landmark),
    url: str(r.url),
    contact_email: str(r.contact_email),
    accepting_campers: bool(r.accepting_campers, false),
    location: r.location ?? null,
    location_string: str(r.location_string),
    images: r.images ?? null,
    synced_at: syncedAt,
  };
}

export function mapArtRow(item: unknown, syncedAt: string): Record<string, unknown> {
  const r = asRecord(item);
  return {
    uid: r.uid,
    year: r.year,
    name: r.name,
    artist: str(r.artist),
    description: str(r.description),
    hometown: str(r.hometown),
    category: str(r.category),
    program: str(r.program),
    url: str(r.url),
    contact_email: str(r.contact_email),
    donation_link: str(r.donation_link),
    location: r.location ?? null,
    location_string: str(r.location_string),
    images: r.images ?? null,
    guided_tours: bool(r.guided_tours, false),
    self_guided_tour_map: bool(r.self_guided_tour_map, false),
    needs_volunteers: bool(r.needs_volunteers, false),
    synced_at: syncedAt,
  };
}

export function mapEventRow(item: unknown, syncedAt: string): Record<string, unknown> {
  const r = asRecord(item);
  const row: Record<string, unknown> = {
    uid: r.uid,
    year: r.year,
    event_id: num(r.event_id),
    title: r.title,
    slug: str(r.slug),
    description: str(r.description),
    print_description: str(r.print_description),
    event_type: r.event_type ?? null,
    all_day: bool(r.all_day, false),
    check_location: bool(r.check_location, false),
    other_location: str(r.other_location),
    url: str(r.url),
    contact: str(r.contact),
    // API: hosted_by_camp / located_at_art → DB join columns (PLA-989).
    hosted_by_camp_uid: str(r.hosted_by_camp),
    located_at_art_uid: str(r.located_at_art),
    synced_at: syncedAt,
  };
  // Only overwrite occurrence_set when the API sent an array. PostgREST
  // merge-duplicates only updates columns present in the JSON body; omitting the
  // key leaves an existing NOT NULL default([]) value intact on conflict, and new
  // inserts still get the column default.
  if (Array.isArray(r.occurrence_set)) {
    row.occurrence_set = r.occurrence_set;
  }
  return row;
}

export function mapRows(resource: BmResource, items: unknown[], syncedAt: string): Record<string, unknown>[] {
  switch (resource) {
    case "camp":
      return items.map((i) => mapCampRow(i, syncedAt));
    case "art":
      return items.map((i) => mapArtRow(i, syncedAt));
    case "event":
      return items.map((i) => mapEventRow(i, syncedAt));
  }
}
