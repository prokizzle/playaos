import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";

const BURNING_MAN_API_BASE = "https://api.burningman.org/api/v1";
const PAGE_SIZE = 60;

interface BurningManArt {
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
  images: Array<{ thumbnail_url: string | null }>;
  url: string | null;
  contact: string | null;
}

// In-memory cache with 1-hour TTL
let artCache: { data: BurningManArt[]; fetchedAt: number } | null = null;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

async function fetchPlayaArt(): Promise<BurningManArt[]> {
  if (artCache && Date.now() - artCache.fetchedAt < CACHE_TTL_MS) {
    return artCache.data;
  }

  const apiKey = process.env.BURNING_MAN_API_KEY;
  if (!apiKey) return [];

  const year = new Date().getFullYear();
  const response = await fetch(`${BURNING_MAN_API_BASE}/art?year=${year}`, {
    headers: {
      Authorization: `apikey ${apiKey}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) return [];

  const data: BurningManArt[] = await response.json();
  artCache = { data, fetchedAt: Date.now() };
  return data;
}

/**
 * GET /api/member/playa/art
 * Search Burning Man playa art installations.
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

    // Sort alphabetically
    filtered.sort((a, b) => a.name.localeCompare(b.name));

    // Paginate
    const totalCount = filtered.length;
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    const start = (page - 1) * PAGE_SIZE;
    const pageArt = filtered.slice(start, start + PAGE_SIZE);

    return apiSuccess({
      art: pageArt.map((a) => ({
        id: a.id,
        name: a.name,
        artist: a.artist,
        description: a.description,
        location: a.location,
        thumbnailUrl: a.images[0]?.thumbnail_url || null,
        url: a.url,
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
