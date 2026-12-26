// Public camp data for the marketing pages, through the org API key. Every function returns a
// Loaded<T> so a page can tell "not configured" and "PlayaOS is down" apart from "nothing yet".
import "server-only";

import type { EventSummary, ImportantDate, OrgConfig } from "@playaos/api-client";

import { type Env, readSiteConfig } from "./config";
import { type Loaded, unavailable } from "./loaded";
import { playaosClient } from "./playaos";

export interface CampProfile {
  /** PlayaOS org id, or null when the profile comes only from this site's environment. */
  id: string | null;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  logoUrl: string | null;
}

/** The profile this site shows when PlayaOS is not configured or not reachable. */
export function fallbackProfile(env: Env = process.env): CampProfile {
  const site = readSiteConfig(env);
  return { id: null, name: site.campName, slug: site.campSlug, tagline: null, description: null, logoUrl: null };
}

export function toCampProfile(org: OrgConfig): CampProfile {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    tagline: org.tagline ?? null,
    description: org.description ?? null,
    logoUrl: org.logoUrl,
  };
}

export async function getCampProfile(env: Env = process.env): Promise<Loaded<CampProfile>> {
  const client = playaosClient(env);
  if (!client.ok) return { status: "unconfigured", missing: client.missing };
  try {
    return { status: "ok", data: toCampProfile(await client.config.org.get()) };
  } catch (error) {
    return unavailable(error, "org.get");
  }
}

/** Published events, earliest first. Needs `org:read` on the API key. */
export async function listPublishedEvents(env: Env = process.env): Promise<Loaded<EventSummary[]>> {
  const client = playaosClient(env);
  if (!client.ok) return { status: "unconfigured", missing: client.missing };
  try {
    const events = await client.config.events.list({ status: "published" });
    return { status: "ok", data: [...events].sort(compareByStart) };
  } catch (error) {
    return unavailable(error, "events.list");
  }
}

/** The camp's visible dates for one event, in date order. */
export async function listImportantDates(eventId: string, env: Env = process.env): Promise<Loaded<ImportantDate[]>> {
  const client = playaosClient(env);
  if (!client.ok) return { status: "unconfigured", missing: client.missing };
  try {
    const dates = await client.config.importantDates.list({ eventId });
    return { status: "ok", data: [...dates].sort((a, b) => a.date.localeCompare(b.date)) };
  } catch (error) {
    return unavailable(error, "importantDates.list");
  }
}

function compareByStart(a: EventSummary, b: EventSummary): number {
  // Undated events sort last.
  return (a.startDate ?? "9999").localeCompare(b.startDate ?? "9999");
}

/**
 * The event a page shows: the requested one when it is published, else the next event that has not
 * ended, else the most recent. Null when there are no published events.
 */
export function chooseEvent(
  events: readonly EventSummary[],
  requested: string | null | undefined,
  today = new Date().toISOString().slice(0, 10),
): EventSummary | null {
  const match = requested ? events.find((event) => event.id === requested) : undefined;
  if (match) return match;
  const current = events.find((event) => (event.endDate ?? event.startDate ?? "9999") >= today);
  return current ?? events.at(-1) ?? null;
}
