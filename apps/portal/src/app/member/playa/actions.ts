"use server";

import { unstable_cache } from "next/cache";

import { db } from "@playa-os/db/client";
import { playaResources } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq } from "drizzle-orm";

export interface PlayaResource {
  id: string;
  title: string;
  summary: string | null;
  external_url: string | null;
  icon: string | null;
  category: string;
  first_timer_only: boolean;
}

export async function getPlayaResources(isFirstTimer: boolean): Promise<PlayaResource[]> {
  const { orgId } = await requireOrgContext();

  try {
    const rows = await db.query.playaResources.findMany({
      columns: {
        id: true,
        title: true,
        summary: true,
        externalUrl: true,
        icon: true,
        category: true,
        firstTimerOnly: true,
      },
      where: isFirstTimer
        ? eq(playaResources.orgId, orgId)
        : and(eq(playaResources.orgId, orgId), eq(playaResources.firstTimerOnly, false)),
      orderBy: [asc(playaResources.sortOrder)],
    });

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      summary: r.summary ?? null,
      external_url: r.externalUrl ?? null,
      icon: r.icon ?? null,
      category: r.category,
      first_timer_only: r.firstTimerOnly ?? false,
    }));
  } catch (error) {
    logError(error, { action: "getPlayaResources" });
    return [];
  }
}

const BURNING_MAN_API_BASE = "https://api.burningman.org/api/v1";

export interface PlayaEvent {
  id: string;
  title: string;
  description: string | null;
  event_type: string | null;
  year: number;
  occurrence_set: Array<{
    start_time: string;
    end_time: string;
  }>;
  hosted_by_camp: string | null;
  located_at_art: string | null;
  url: string | null;
  contact: string | null;
}

export interface PlayaArt {
  id: string;
  name: string;
  artist: string | null;
  description: string | null;
  year: number;
  location: {
    hour: number | null;
    minute: number | null;
    distance: number | null;
    string: string | null;
  } | null;
  images: Array<{
    thumbnail_url: string | null;
  }>;
  url: string | null;
  contact: string | null;
}

async function fetchFromBurningManAPI<T>(endpoint: string): Promise<T | null> {
  const apiKey = process.env.BURNING_MAN_API_KEY;

  if (!apiKey) {
    logWarning("BURNING_MAN_API_KEY not configured", { action: "fetchFromBurningManAPI" });
    return null;
  }

  try {
    const response = await fetch(`${BURNING_MAN_API_BASE}${endpoint}`, {
      headers: {
        Authorization: `apikey ${apiKey}`,
        Accept: "application/json",
      },
      next: { revalidate: 3600 }, // Cache for 1 hour
    });

    if (!response.ok) {
      const status = response.status;
      const statusText = response.statusText;
      const message = `Burning Man API error: ${status} ${statusText}`;
      const logContext = {
        action: "fetchFromBurningManAPI",
        extra: { status, statusText },
      };

      if (status === 401 || status === 403) {
        logWarning(message, logContext);
      } else {
        logError(message, logContext);
      }

      return null;
    }

    return response.json();
  } catch (error) {
    logError(error, { action: "fetchFromBurningManAPI" });
    return null;
  }
}

// Cache the results for 1 hour to avoid hammering the API
export const getPlayaEvents = unstable_cache(
  async (): Promise<PlayaEvent[]> => {
    const year = new Date().getFullYear();
    const data = await fetchFromBurningManAPI<PlayaEvent[]>(`/events?year=${year}`);
    return data || [];
  },
  ["playa-events"],
  { revalidate: 3600 },
);

export const getPlayaArt = unstable_cache(
  async (): Promise<PlayaArt[]> => {
    const year = new Date().getFullYear();
    const data = await fetchFromBurningManAPI<PlayaArt[]>(`/art?year=${year}`);
    return data || [];
  },
  ["playa-art"],
  { revalidate: 3600 },
);

// Search events by keyword
export async function searchPlayaEvents(query: string): Promise<PlayaEvent[]> {
  const events = await getPlayaEvents();
  const searchLower = query.toLowerCase();

  return events.filter(
    (event) =>
      event.title.toLowerCase().includes(searchLower) ||
      event.description?.toLowerCase().includes(searchLower) ||
      event.hosted_by_camp?.toLowerCase().includes(searchLower),
  );
}

// Filter events by type
export async function filterPlayaEventsByType(eventType: string): Promise<PlayaEvent[]> {
  const events = await getPlayaEvents();
  return events.filter((event) => event.event_type === eventType);
}
