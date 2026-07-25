/**
 * Generic `search` / `fetch` logic for ChatGPT Deep Research connectors
 * (PLA-962). Deep Research requires two tools with exact names and result
 * shapes:
 *
 *   search(query) -> { results: [{ id, title, url }] }
 *   fetch(id)     -> { id, title, text, url, metadata }
 *
 * These wrap the same anonymous public data as the gift-layer tools (Burning
 * Man events + art, the public camp directory, the public marketplace) behind
 * an opaque `"<type>:<key>"` id scheme. The static packing template is
 * intentionally excluded — it has no per-item identity and is served by its
 * own tool.
 *
 * This module holds the pure, testable logic; `public.ts` registers thin MCP
 * tools over it.
 */

import { getPublicCampBySlug, getPublicListingById, listPublicCamps, listPublicListings } from "@playa-os/db";
import { fetchPlayaArt, fetchPlayaEvents } from "@playa-os/shared/playa";

/** A single Deep Research search hit. */
export interface SearchResult {
  id: string;
  title: string;
  url: string;
}

/** A single Deep Research fetched document. */
export interface FetchDocument {
  id: string;
  title: string;
  text: string;
  url: string;
  metadata: Record<string, unknown>;
}

// Deep Research caps: total merged hits, and a per-source slice so no single
// source starves the others before the merge (50 / 4 ≈ 12–13 each).
const MAX_RESULTS = 50;
const PER_SOURCE = 13;

const CAMP_BASE = "https://playaos.app";

function campUrl(slug: string): string {
  return `https://${slug}.playaos.app`;
}

function listingUrl(id: string): string {
  return `${CAMP_BASE}/marketplace/${id}`;
}

/**
 * Search all four public sources and merge into `{ results }`. Events + art are
 * fetched in full and filtered client-side (case-insensitive over
 * title/name/description/artist), matching the gift-layer tools; camps +
 * listings push the query into their own queries. An empty query returns a
 * reasonable default set (still capped). Results are capped at 50 total.
 */
export async function searchResources(query: string): Promise<{ results: SearchResult[] }> {
  const q = query.trim().toLowerCase();

  const [events, art, camps, listings] = await Promise.all([
    fetchPlayaEvents(),
    fetchPlayaArt(),
    listPublicCamps(q ? { query: q, limit: PER_SOURCE } : { limit: PER_SOURCE }),
    listPublicListings(q ? { query: q, limit: PER_SOURCE } : { limit: PER_SOURCE }),
  ]);

  const eventHits = (
    q
      ? events.filter((e) => e.title.toLowerCase().includes(q) || (e.description ?? "").toLowerCase().includes(q))
      : events
  )
    .slice(0, PER_SOURCE)
    .map<SearchResult>((e) => ({ id: `event:${e.uid}`, title: e.title, url: e.url ?? "" }));

  const artHits = (
    q
      ? art.filter(
          (a) =>
            a.name.toLowerCase().includes(q) ||
            (a.artist ?? "").toLowerCase().includes(q) ||
            (a.description ?? "").toLowerCase().includes(q),
        )
      : art
  )
    .slice(0, PER_SOURCE)
    .map<SearchResult>((a) => ({ id: `art:${a.uid}`, title: a.name, url: a.url ?? "" }));

  const campHits = camps
    .slice(0, PER_SOURCE)
    .map<SearchResult>((c) => ({ id: `camp:${c.slug}`, title: c.name, url: campUrl(c.slug) }));

  const listingHits = listings.map<SearchResult>((l) => ({
    id: `listing:${l.id}`,
    title: l.title,
    url: listingUrl(l.id),
  }));

  const results = [...eventHits, ...artHits, ...campHits, ...listingHits].slice(0, MAX_RESULTS);
  return { results };
}

function parseId(id: string): { type: string; key: string } {
  const sep = id.indexOf(":");
  if (sep <= 0 || sep === id.length - 1) {
    throw new Error(`Resource not found: malformed id "${id}"`);
  }
  return { type: id.slice(0, sep), key: id.slice(sep + 1) };
}

function joinLines(lines: Array<string | null | undefined>): string {
  return lines.filter((l): l is string => Boolean(l?.trim())).join("\n");
}

/**
 * Fetch a single resource by its opaque `"<type>:<key>"` id, resolving the
 * record from its source and rendering a Deep Research document. Throws a
 * "Resource not found" error on an unknown/malformed id or a missing record.
 */
export async function fetchResource(id: string): Promise<FetchDocument> {
  const { type, key } = parseId(id);

  switch (type) {
    case "event": {
      const events = await fetchPlayaEvents();
      const event = events.find((e) => e.uid === key);
      if (!event) throw new Error(`Resource not found: ${id}`);
      const text = joinLines([
        event.title,
        event.description,
        event.hosted_by_camp ? `Hosted by ${event.hosted_by_camp}` : null,
        event.other_location ?? null,
      ]);
      return {
        id,
        title: event.title,
        text,
        url: event.url ?? "",
        metadata: {
          type: "event",
          uid: event.uid,
          year: event.year,
          hosted_by_camp: event.hosted_by_camp ?? null,
          event_type: event.event_type ?? null,
        },
      };
    }

    case "art": {
      const art = await fetchPlayaArt();
      const piece = art.find((a) => a.uid === key);
      if (!piece) throw new Error(`Resource not found: ${id}`);
      const text = joinLines([
        piece.name,
        piece.artist ? `By ${piece.artist}` : null,
        piece.description,
        piece.location_string ?? null,
      ]);
      return {
        id,
        title: piece.name,
        text,
        url: piece.url ?? "",
        metadata: {
          type: "art",
          uid: piece.uid,
          year: piece.year,
          artist: piece.artist ?? null,
          category: piece.category ?? null,
        },
      };
    }

    case "camp": {
      const camp = await getPublicCampBySlug(key);
      if (!camp) throw new Error(`Resource not found: ${id}`);
      const text = joinLines([
        camp.name,
        camp.tagline,
        camp.description,
        camp.community ? `Community: ${camp.community.name}` : null,
      ]);
      return {
        id,
        title: camp.name,
        text,
        url: campUrl(camp.slug),
        metadata: {
          type: "camp",
          id: camp.id,
          slug: camp.slug,
          community: camp.community?.slug ?? null,
        },
      };
    }

    case "listing": {
      const listing = await getPublicListingById(key);
      if (!listing) throw new Error(`Resource not found: ${id}`);
      const text = joinLines([
        listing.title,
        listing.body,
        listing.price != null ? `Price: ${listing.price}` : null,
        listing.location ? `Location: ${listing.location}` : null,
      ]);
      return {
        id,
        title: listing.title,
        text,
        url: listingUrl(listing.id),
        metadata: {
          type: "listing",
          id: listing.id,
          category: listing.category,
          subcategory: listing.subcategory,
          price: listing.price,
          location: listing.location,
        },
      };
    }

    default:
      throw new Error(`Resource not found: unknown type "${type}"`);
  }
}
