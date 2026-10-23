import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { createBmClient } from "@/lib/supabase/bm-client";
import { getCurrentBmYear, isValidDateString, parsePageSize } from "@/lib/supabase/bm-helpers";
import { buildIlikeOrFilter } from "@/lib/supabase/search-filter";
import type { BmEventRow, BmOccurrenceRow } from "@/types/bm-tables";

const DEFAULT_PAGE_SIZE = 50;

interface OccurrenceResponse {
  startTime: string;
  endTime: string;
  date: string;
}

interface EventResponse {
  uid: string;
  title: string | null;
  description: string | null;
  eventType: string | null;
  eventTypeAbbr: string | null;
  hostedByCamp: string | null;
  locatedAtArt: string | null;
  url: string | null;
  allDay: boolean;
  occurrences: OccurrenceResponse[];
}

/**
 * GET /api/member/playa/events
 * Search and filter Burning Man playa events from bm_events + bm_occurrences tables.
 *
 * Query params:
 *   q        - search term (matches title, description, hosted_by_camp)
 *   type     - filter by event_type
 *   date     - filter by occurrence date (YYYY-MM-DD)
 *   page     - page number (1-based, default 1)
 *   pageSize - results per page (1-100, default 50)
 */
export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, error } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  const token = request.headers.get("authorization")?.substring(7) ?? "";
  const supabase = createBmClient(token);

  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.toLowerCase() || "";
    const eventType = searchParams.get("type") || "";
    const date = searchParams.get("date") || "";
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
    const pageSize = parsePageSize(searchParams.get("pageSize"), DEFAULT_PAGE_SIZE);

    // Validate date format if provided
    if (date && !isValidDateString(date)) {
      return apiError("Invalid date format. Use YYYY-MM-DD.", 400);
    }

    const year = await getCurrentBmYear(supabase);

    // If filtering by date, first get event UIDs that have occurrences on that date.
    // NOTE: The `.in("uid", eventUidsForDate)` approach is bounded by the number of
    // events on a single date (typically <500 for BM). For significantly larger datasets
    // a DB-side join or RPC would be more efficient.
    let eventUidsForDate: string[] | null = null;
    if (date) {
      const { data: occRows, error: occError } = await supabase
        .from("bm_occurrences")
        .select("event_uid")
        .eq("date", date);

      if (occError) {
        logError(occError, { action: "member/playa/events", extra: { detail: "occurrence date query failed" } });
        return apiError("Failed to fetch playa events", 500);
      }

      const rawOccRows = (occRows ?? []) as Array<{ event_uid: string }>;
      eventUidsForDate = [...new Set(rawOccRows.map((r) => r.event_uid))];
      // If no events match the date, eventUidsForDate stays empty and the
      // main query's .in("uid", []) returns 0 rows — no early return needed
      // so eventTypes is still populated for the filter dropdown.
    }

    // Build event query -- order alphabetically by title for browsing.
    let dbQuery = supabase
      .from("bm_events")
      .select("uid, title, description, event_type, event_type_abbr, hosted_by_camp, located_at_art, url, all_day", {
        count: "exact",
      })
      .eq("year", year)
      .order("title", { ascending: true });

    if (query) {
      dbQuery = dbQuery.or(buildIlikeOrFilter(["title", "description", "hosted_by_camp"], query));
    }

    if (eventType) {
      dbQuery = dbQuery.eq("event_type", eventType);
    }

    // When filtering by date, scope to matching event UIDs.
    // An empty array means the date had no occurrences — use a dummy value
    // so the query returns 0 rows (PostgREST .in([]) is undefined behavior).
    if (eventUidsForDate) {
      dbQuery = dbQuery.in("uid", eventUidsForDate.length > 0 ? eventUidsForDate : ["__none__"]);
    }

    const start = (page - 1) * pageSize;
    dbQuery = dbQuery.range(start, start + pageSize - 1);

    const { data: rawEventRows, count, error: evtError } = await dbQuery;

    if (evtError) {
      logError(evtError, { action: "member/playa/events", extra: { detail: "events query failed" } });
      return apiError("Failed to fetch playa events", 500);
    }

    const eventRows = (rawEventRows ?? []) as Pick<
      BmEventRow,
      | "uid"
      | "title"
      | "description"
      | "event_type"
      | "event_type_abbr"
      | "hosted_by_camp"
      | "located_at_art"
      | "url"
      | "all_day"
    >[];
    const totalCount = count ?? 0;
    const totalPages = Math.ceil(totalCount / pageSize);
    const eventUids = eventRows.map((e) => e.uid);

    // Fetch occurrences for the returned events
    const occurrencesByEvent = new Map<string, OccurrenceResponse[]>();
    if (eventUids.length > 0) {
      const { data: rawOccRows, error: occError } = await supabase
        .from("bm_occurrences")
        .select("event_uid, start_time, end_time, date")
        .in("event_uid", eventUids)
        .order("start_time", { ascending: true });

      if (occError) {
        logError(occError, { action: "member/playa/events", extra: { detail: "occurrences query failed" } });
        return apiError("Failed to fetch event occurrences", 500);
      }

      const occRows = (rawOccRows ?? []) as BmOccurrenceRow[];
      for (const occ of occRows) {
        const list = occurrencesByEvent.get(occ.event_uid) ?? [];
        list.push({
          startTime: occ.start_time,
          endTime: occ.end_time,
          date: occ.date,
        });
        occurrencesByEvent.set(occ.event_uid, list);
      }
    }

    // Get unique event types for filter dropdown (scoped to current year)
    const { data: typeRows, error: typeError } = await supabase
      .from("bm_events")
      .select("event_type")
      .eq("year", year)
      .not("event_type", "is", null);

    if (typeError) {
      logError(typeError, { action: "member/playa/events", extra: { detail: "eventTypes query failed" } });
    }

    const rawTypeRows = (typeRows ?? []) as Array<{ event_type: string | null }>;
    const eventTypes = [...new Set(rawTypeRows.map((r) => r.event_type).filter(Boolean))];

    const events: EventResponse[] = eventRows.map((e) => ({
      uid: e.uid,
      title: e.title,
      description: e.description,
      eventType: e.event_type,
      eventTypeAbbr: e.event_type_abbr,
      hostedByCamp: e.hosted_by_camp,
      locatedAtArt: e.located_at_art,
      url: e.url,
      allDay: e.all_day ?? false,
      occurrences: occurrencesByEvent.get(e.uid) ?? [],
    }));

    return apiSuccess({
      events,
      eventTypes,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages,
      },
    });
  } catch (err) {
    logError(err, { action: "member/playa/events" });
    return apiError("Failed to fetch playa events", 500);
  }
}
