"use server";

import { unstable_cache } from "next/cache";

import { logError, logWarning } from "@/lib/errors/logger";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createClient } from "@/lib/supabase/server";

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
  assertLegacyBackend("Playa resources — use /member/playa on the PlayaOS portal");
  const supabase = await createClient();

  let query = supabase
    .from("playa_resources")
    .select("id, title, summary, external_url, icon, category, first_timer_only")
    .order("sort_order");

  if (!isFirstTimer) {
    query = query.eq("first_timer_only", false);
  }

  const { data, error } = await query;
  if (error) {
    logError(error, { action: "getPlayaResources" });
  }
  return (data ?? []).map((r) => ({
    ...r,
    first_timer_only: r.first_timer_only ?? false,
  }));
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
