import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";

const BURNING_MAN_API_BASE = "https://api.burningman.org/api/v1";
const PAGE_SIZE = 50;

interface BurningManEvent {
  id: string;
  title: string;
  description: string | null;
  event_type: string | null;
  year: number;
  occurrence_set: Array<{ start_time: string; end_time: string }>;
  hosted_by_camp: string | null;
  located_at_art: string | null;
  url: string | null;
  contact: string | null;
}

// In-memory cache with 1-hour TTL
let eventsCache: { data: BurningManEvent[]; fetchedAt: number } | null = null;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

async function fetchPlayaEvents(): Promise<BurningManEvent[]> {
  if (eventsCache && Date.now() - eventsCache.fetchedAt < CACHE_TTL_MS) {
    return eventsCache.data;
  }

  const apiKey = process.env.BURNING_MAN_API_KEY;
  if (!apiKey) return [];

  const year = new Date().getFullYear();
  const response = await fetch(`${BURNING_MAN_API_BASE}/events?year=${year}`, {
    headers: {
      Authorization: `apikey ${apiKey}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) return [];

  const data: BurningManEvent[] = await response.json();
  eventsCache = { data, fetchedAt: Date.now() };
  return data;
}

/**
 * GET /api/member/playa/events
 * Search and filter Burning Man playa events.
 *
 * Query params:
 *   q     - search term (matches title, description, hosted_by_camp)
 *   type  - filter by event_type
 *   page  - page number (1-based, default 1)
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.toLowerCase() || "";
    const eventType = searchParams.get("type") || "";
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10));

    const allEvents = await fetchPlayaEvents();

    if (allEvents.length === 0 && !process.env.BURNING_MAN_API_KEY) {
      return apiError("Burning Man API key not configured", 503);
    }

    // Apply filters
    let filtered = allEvents;

    if (query) {
      filtered = filtered.filter(
        (e) =>
          e.title.toLowerCase().includes(query) ||
          e.description?.toLowerCase().includes(query) ||
          e.hosted_by_camp?.toLowerCase().includes(query),
      );
    }

    if (eventType) {
      filtered = filtered.filter((e) => e.event_type === eventType);
    }

    // Sort by first occurrence start time
    filtered.sort((a, b) => {
      const aTime = a.occurrence_set[0]?.start_time || "";
      const bTime = b.occurrence_set[0]?.start_time || "";
      return aTime.localeCompare(bTime);
    });

    // Paginate
    const totalCount = filtered.length;
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    const start = (page - 1) * PAGE_SIZE;
    const pageEvents = filtered.slice(start, start + PAGE_SIZE);

    // Get unique event types for filter dropdown
    const eventTypes = Array.from(new Set(allEvents.map((e) => e.event_type).filter(Boolean)));

    return apiSuccess({
      events: pageEvents.map((e) => ({
        id: e.id,
        title: e.title,
        description: e.description,
        eventType: e.event_type,
        occurrences: e.occurrence_set,
        hostedByCamp: e.hosted_by_camp,
        locatedAtArt: e.located_at_art,
        url: e.url,
      })),
      eventTypes,
      pagination: {
        page,
        pageSize: PAGE_SIZE,
        totalCount,
        totalPages,
      },
    });
  } catch (err) {
    logError(err, { action: "member/playa/events" });
    return apiError("Failed to fetch playa events", 500);
  }
}
