import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { fetchPlayaEvents } from "@playa-os/shared/playa";

const PAGE_SIZE = 50;

/**
 * GET /api/member/playa/events
 * Search and filter Burning Man playa events. Data comes from the shared,
 * schema-validated BM module (@playa-os/shared/playa, PLA-848).
 *
 * Query params:
 *   q     - search term (matches title, description, hosted_by_camp)
 *   type  - filter by event_type label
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
      filtered = filtered.filter((e) => e.event_type?.label === eventType);
    }

    // Sort by first occurrence start time
    filtered = [...filtered].sort((a, b) => {
      const aTime = a.occurrence_set[0]?.start_time || "";
      const bTime = b.occurrence_set[0]?.start_time || "";
      return aTime.localeCompare(bTime);
    });

    // Paginate
    const totalCount = filtered.length;
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    const start = (page - 1) * PAGE_SIZE;
    const pageEvents = filtered.slice(start, start + PAGE_SIZE);

    // Get unique event-type labels for the filter dropdown
    const eventTypes = Array.from(
      new Set(allEvents.map((e) => e.event_type?.label).filter((label): label is string => !!label)),
    );

    return apiSuccess({
      events: pageEvents.map((e) => ({
        id: e.uid,
        title: e.title,
        description: e.description ?? null,
        eventType: e.event_type?.label ?? null,
        occurrences: e.occurrence_set,
        hostedByCamp: e.hosted_by_camp ?? null,
        locatedAtArt: e.located_at_art ?? null,
        url: e.url ?? null,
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
