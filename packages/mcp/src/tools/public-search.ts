/**
 * Generic `search` / `fetch` logic for ChatGPT Deep Research connectors
 * (PLA-962). Deep Research requires two tools with exact names and result
 * shapes:
 *
 *   search(query) -> { results: [{ id, title, url }] }
 *   fetch(id)     -> { id, title, text, url, metadata }
 *
 * These wrap the same anonymous public data as the gift-layer tools (Burning
 * Man events, art, camps and mutant vehicles, the public camp directory, the public marketplace) behind
 * an opaque `"<type>:<key>"` id scheme. The static packing template is
 * intentionally excluded — it has no per-item identity and is served by its
 * own tool.
 *
 * This module holds the pure, testable logic; `public.ts` registers thin MCP
 * tools over it.
 */

import { getPublicCampBySlug, getPublicListingById, listPublicCamps, listPublicListings } from "@playa-os/db";

import {
  currentBmYear,
  getBmArtByUid,
  getBmEventByUid,
  getBmRecordByUid,
  listBmArt,
  listBmCamps,
  listBmEvents,
  listBmMutantVehicles,
} from "./burning-man.js";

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
// source starves the others before the merge (six sources, round-robin merge).
const MAX_RESULTS = 50;
const PER_SOURCE = 9;

const CAMP_BASE = "https://playaos.app";

function campUrl(slug: string): string {
  return `https://${slug}.playaos.app`;
}

function listingUrl(id: string): string {
  return `${CAMP_BASE}/marketplace/${id}`;
}

function unavailable() {
  return { items: [], total: 0, availability: { state: "unavailable", source: "https://api.burningman.org" } };
}
function unsupported() {
  return { items: [], total: 0, availability: { state: "unsupported_year", source: "https://api.burningman.org" } };
}

/** Search cached official data plus the independent camp directory and marketplace. */
export async function searchResources(
  query: string,
  year = currentBmYear(),
): Promise<{ results: SearchResult[]; dataStatus: Record<string, unknown> }> {
  const q = query.trim().toLowerCase();

  const [eventPage, artPage, bmCampPage, vehiclePage, camps, listings] = await Promise.all([
    listBmEvents({ year, query: q || undefined, limit: PER_SOURCE }).catch(() => ({
      items: [],
      total: 0,
      availability: { state: "unavailable", source: "https://api.burningman.org" },
    })),
    year >= 2015 ? listBmArt({ year, query: q || undefined, limit: PER_SOURCE }).catch(unavailable) : unsupported(),
    year >= 2015 ? listBmCamps({ year, query: q || undefined, limit: PER_SOURCE }).catch(unavailable) : unsupported(),
    year >= 2026
      ? listBmMutantVehicles({ year, query: q || undefined, limit: PER_SOURCE }).catch(unavailable)
      : unsupported(),
    listPublicCamps(q ? { query: q, limit: PER_SOURCE } : { limit: PER_SOURCE }),
    listPublicListings(q ? { query: q, limit: PER_SOURCE } : { limit: PER_SOURCE }),
  ]);

  const eventHits = eventPage.items.slice(0, PER_SOURCE).map<SearchResult>((e) => ({
    id: `event:${year}:${e.uid}`,
    title: e.title,
    url: e.url ?? "",
  }));

  const artHits = artPage.items.slice(0, PER_SOURCE).map<SearchResult>((a) => ({
    id: `art:${year}:${a.uid}`,
    title: a.name,
    url: a.url ?? "",
  }));

  const campHits = camps
    .slice(0, PER_SOURCE)
    .map<SearchResult>((c) => ({ id: `camp:${c.slug}`, title: c.name, url: campUrl(c.slug) }));

  const listingHits = listings.slice(0, PER_SOURCE).map<SearchResult>((l) => ({
    id: `listing:${l.id}`,
    title: l.title,
    url: listingUrl(l.id),
  }));

  const officialCampHits = bmCampPage.items
    .slice(0, PER_SOURCE)
    .map<SearchResult>((c) => ({ id: `bm-camp:${year}:${c.uid}`, title: c.name, url: c.url ?? "" }));
  const vehicleHits = vehiclePage.items
    .slice(0, PER_SOURCE)
    .map<SearchResult>((v) => ({ id: `mv:${year}:${v.uid}`, title: v.name, url: v.url ?? "" }));
  const sources = [eventHits, artHits, officialCampHits, vehicleHits, campHits, listingHits];
  const results: SearchResult[] = [];
  for (let i = 0; i < PER_SOURCE && results.length < MAX_RESULTS; i++) {
    for (const source of sources) {
      if (source[i] && results.length < MAX_RESULTS) results.push(source[i]);
    }
  }
  return {
    results,
    dataStatus: {
      events: eventPage.availability,
      art: artPage.availability,
      bmCamps: bmCampPage.availability,
      mutantVehicles: vehiclePage.availability,
    },
  };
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
      const [year, uid] = parseYearKey(key);
      const event = await getBmEventByUid(uid, year);
      if (!event) throw new Error(`Resource not found: ${id}`);
      const text = joinLines([
        event.title,
        event.description,
        // Resolve the public camp name from the same year.
        event.hostedByCampName ? `Hosted by ${event.hostedByCampName}` : null,
        event.locatedAtArtName ? `At ${event.locatedAtArtName}` : event.otherLocation,
      ]);
      return {
        id,
        title: event.title,
        text,
        url: event.url ?? "",
        metadata: {
          dataStatus: event.dataStatus,
          type: "event",
          uid: event.uid,
          year: event.year,
          hosted_by_camp: event.hostedByCampName,
          event_type: event.eventType,
        },
      };
    }

    case "art": {
      const [year, uid] = parseYearKey(key);
      const piece = await getBmArtByUid(uid, year);
      if (!piece) throw new Error(`Resource not found: ${id}`);
      const text = joinLines([
        piece.name,
        piece.artist ? `By ${piece.artist}` : null,
        piece.description,
        piece.locationString,
      ]);
      return {
        id,
        title: piece.name,
        text,
        url: piece.url ?? "",
        metadata: {
          dataStatus: piece.dataStatus,
          type: "art",
          uid: piece.uid,
          year: piece.year,
          artist: piece.artist,
          hometown: piece.hometown,
        },
      };
    }

    case "bm-camp":
    case "mv": {
      const [year, uid] = parseYearKey(key);
      const { record, dataStatus } = await getBmRecordByUid(type === "mv" ? "mv" : "camp", uid);
      if (!record || record.year !== year || !("name" in record)) throw new Error(`Resource not found: ${id}`);
      return {
        id,
        title: record.name,
        text: joinLines([record.name, record.description, record.hometown]),
        url: record.url ?? "",
        metadata: { ...record, type, dataStatus },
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

function parseYearKey(key: string): [number, string] {
  const index = key.indexOf(":");
  if (index < 0) return [currentBmYear(), key]; // Legacy ids resolve only in the explicit current year.
  const year = Number(key.slice(0, index));
  const uid = key.slice(index + 1);
  if (!Number.isInteger(year) || year < 2009 || year > 2100 || !uid)
    throw new Error("Resource not found: invalid year/id");
  return [year, uid];
}
