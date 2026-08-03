import type { NextRequest } from "next/server";

import { currentBmYear, describeAvailability, listBmEvents, listBmEventTypes } from "@playa-os/db";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";

const PAGE_SIZE = 50;

/**
 * GET /api/member/playa/events
 * Search and filter Burning Man playa events. Reads the ingested `bm_events`
 * table (PLA-992); nothing here calls api.burningman.org.
 *
 * Query params:
 *   q     - full-text search over title, description, and the hosting camp's name
 *   type  - filter by event_type label
 *   page  - page number (1-based, default 1)
 *
 * `hostedByCamp` is the joined camp name. It used to be the raw uid, so clients
 * were rendering an opaque identifier.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") || "";
    const eventType = searchParams.get("type") || "";
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10));
    const year = currentBmYear();

    // The type filter is pushed into SQL alongside pagination so `total` is the
    // filtered count. An earlier draft fetched 5000 rows and filtered here, which
    // reported the post-filter page size as the total and broke pagination.
    const { items, total, availability } = await listBmEvents({
      year,
      query,
      eventType: eventType || undefined,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      // Chronological, matching what this page showed before PLA-992.
      orderBy: "start_time",
    });

    return apiSuccess({
      events: items.map((e) => ({
        id: e.uid,
        title: e.title,
        description: e.description,
        eventType: e.eventType?.label ?? null,
        occurrences: e.occurrenceSet,
        hostedByCamp: e.hostedByCampName,
        locatedAtArt: e.locatedAtArtName,
        url: e.url,
      })),
      eventTypes: await listBmEventTypes(year),
      note: describeAvailability(availability, "event", year),
      pagination: {
        page,
        pageSize: PAGE_SIZE,
        totalCount: total,
        totalPages: Math.ceil(total / PAGE_SIZE),
      },
    });
  } catch (err) {
    logError(err, { action: "member/playa/events" });
    return apiError("Failed to fetch playa events", 500);
  }
}
