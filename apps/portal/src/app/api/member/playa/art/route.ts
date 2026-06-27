import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { fetchPlayaArt } from "@playa-os/shared/playa";

const PAGE_SIZE = 60;

/**
 * GET /api/member/playa/art
 * Search Burning Man playa art installations. Data comes from the shared,
 * schema-validated BM module (@playa-os/shared/playa, PLA-848).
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
    const query = searchParams.get("q")?.toLowerCase() || "";
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10));

    const allArt = await fetchPlayaArt();

    if (allArt.length === 0 && !process.env.BURNING_MAN_API_KEY) {
      return apiError("Burning Man API key not configured", 503);
    }

    // Apply search filter
    let filtered = allArt;

    if (query) {
      filtered = filtered.filter(
        (a) =>
          a.name.toLowerCase().includes(query) ||
          a.artist?.toLowerCase().includes(query) ||
          a.description?.toLowerCase().includes(query),
      );
    }

    // Sort alphabetically (copy first — the shared cache array is frozen)
    filtered = [...filtered].sort((a, b) => a.name.localeCompare(b.name));

    // Paginate
    const totalCount = filtered.length;
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    const start = (page - 1) * PAGE_SIZE;
    const pageArt = filtered.slice(start, start + PAGE_SIZE);

    return apiSuccess({
      art: pageArt.map((a) => ({
        id: a.uid,
        name: a.name,
        artist: a.artist ?? null,
        description: a.description ?? null,
        location: a.location ?? null,
        locationString: a.location_string ?? null,
        thumbnailUrl: a.images?.[0]?.thumbnail_url ?? null,
        url: a.url ?? null,
      })),
      pagination: {
        page,
        pageSize: PAGE_SIZE,
        totalCount,
        totalPages,
      },
    });
  } catch (err) {
    logError(err, { action: "member/playa/art" });
    return apiError("Failed to fetch playa art", 500);
  }
}
