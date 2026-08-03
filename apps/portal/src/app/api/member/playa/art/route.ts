import type { NextRequest } from "next/server";

import { currentBmYear, describeAvailability, listBmArt } from "@playa-os/db";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";

const PAGE_SIZE = 60;

/**
 * GET /api/member/playa/art
 * Search Burning Man playa art installations. Data comes from the shared,
 * schema-validated BM module (the ingested bm_art table, PLA-992).
 *
 * Query params:
 *   q    - search term (matches name, artist, description)
 *   page - page number (1-based, default 1)
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") || "";
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10));
    const year = currentBmYear();

    const { items, total, availability } = await listBmArt({
      year,
      query,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    });

    return apiSuccess({
      art: items.map((a) => ({
        id: a.uid,
        name: a.name,
        artist: a.artist,
        description: a.description,
        location: a.location,
        locationString: a.locationString,
        thumbnailUrl: a.images[0]?.thumbnail_url ?? null,
        url: a.url,
      })),
      note: describeAvailability(availability, "art", year),
      pagination: {
        page,
        pageSize: PAGE_SIZE,
        totalCount: total,
        totalPages: Math.ceil(total / PAGE_SIZE),
      },
    });
  } catch (err) {
    logError(err, { action: "member/playa/art" });
    return apiError("Failed to fetch playa art", 500);
  }
}
