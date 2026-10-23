import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { createBmClient } from "@/lib/supabase/bm-client";
import { getCurrentBmYear, parsePageSize } from "@/lib/supabase/bm-helpers";
import { buildIlikeOrFilter } from "@/lib/supabase/search-filter";
import type { BmArtRow } from "@/types/bm-tables";

const DEFAULT_PAGE_SIZE = 60;

interface ArtResponse {
  uid: string;
  name: string | null;
  artist: string | null;
  description: string | null;
  locationString: string | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  imageUrl: string | null;
  donationLink: string | null;
  url: string | null;
}

/**
 * GET /api/member/playa/art
 * Search Burning Man playa art installations from bm_art table.
 *
 * Query params:
 *   q        - search term (matches name, artist, description)
 *   page     - page number (1-based, default 1)
 *   pageSize - results per page (1-100, default 60)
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
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
    const pageSize = parsePageSize(searchParams.get("pageSize"), DEFAULT_PAGE_SIZE);

    const year = await getCurrentBmYear(supabase);

    let dbQuery = supabase
      .from("bm_art")
      .select(
        "uid, name, description, artist, location_string, gps_latitude, gps_longitude, image_url, donation_link, url",
        { count: "exact" },
      )
      .eq("year", year)
      .order("name", { ascending: true });

    if (query) {
      dbQuery = dbQuery.or(buildIlikeOrFilter(["name", "artist", "description"], query));
    }

    const start = (page - 1) * pageSize;
    dbQuery = dbQuery.range(start, start + pageSize - 1);

    const { data, count, error: dbError } = await dbQuery;

    if (dbError) {
      logError(dbError, { action: "member/playa/art", extra: { detail: "query failed" } });
      return apiError("Failed to fetch playa art", 500);
    }

    const rows = (data ?? []) as Pick<
      BmArtRow,
      | "uid"
      | "name"
      | "description"
      | "artist"
      | "location_string"
      | "gps_latitude"
      | "gps_longitude"
      | "image_url"
      | "donation_link"
      | "url"
    >[];
    const totalCount = count ?? 0;
    const totalPages = Math.ceil(totalCount / pageSize);

    const art: ArtResponse[] = rows.map((row) => ({
      uid: row.uid,
      name: row.name,
      artist: row.artist,
      description: row.description,
      locationString: row.location_string,
      gpsLatitude: row.gps_latitude,
      gpsLongitude: row.gps_longitude,
      imageUrl: row.image_url,
      donationLink: row.donation_link,
      url: row.url,
    }));

    return apiSuccess({
      art,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages,
      },
    });
  } catch (err) {
    logError(err, { action: "member/playa/art" });
    return apiError("Failed to fetch playa art", 500);
  }
}
