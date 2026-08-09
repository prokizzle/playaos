/**
 * Public-data MCP tools for the gift layer (PLA-848 / M2).
 *
 * These wrap the same public data as the
 * `/api/public/*` REST surface (Burning Man events + art, the canonical
 * packing list, the public camp directory). The hosted `/mcp` transport
 * requires a PlayaOS account, while registration stays isolated from the
 * per-org private tools.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import type { ResolvedItem } from "@playa-os/db";
import {
  bmPlayaStats,
  currentBmYear,
  describeAvailability,
  describeSimilarAvailability,
  getPackingTemplate,
  listBmArt,
  listBmCamps,
  listBmEvents,
  listPublicCamps,
  listPublicListings,
  listSimilarBmCamps,
  listSimilarBmEvents,
  SHELTER_TYPES,
} from "@playa-os/db";
import { z } from "zod";

import { safeWidgetHandler, sanitizeError } from "../tool-helpers.js";
import { toolError } from "../tool-results.js";
import { READS } from "./annotations.js";
import { fetchResource, searchResources } from "./public-search.js";
import { requiredAccountToolMeta } from "./security.js";
import {
  ALL_WIDGETS,
  artWidget,
  bmCampsWidget,
  directoryWidget,
  eventsWidget,
  listingsWidget,
  packingWidget,
  registerWidgetResource,
  widgetToolMeta,
} from "./widgets.js";

// Cap list responses so a single tool call doesn't dump thousands of rows into
// an AI client's context (the BM API returns ~2k events / ~300 art).
const RESULT_LIMIT = 50;

export function registerPublicTools(server: McpServer): void {
  // Widget HTML resources consumed by the tools below. Driven off ALL_WIDGETS so
  // a new widget cannot be registered here yet missed by the per-widget tests —
  // which is how bmCampsWidget ended up untested.
  for (const widget of ALL_WIDGETS) registerWidgetResource(server, widget);
  const eventsMeta = widgetToolMeta(eventsWidget);
  const artMeta = widgetToolMeta(artWidget);
  const packingMeta = widgetToolMeta(packingWidget);
  const directoryMeta = widgetToolMeta(directoryWidget);
  const listingsMeta = widgetToolMeta(listingsWidget);
  const bmCampsMeta = widgetToolMeta(bmCampsWidget);

  // ─── playaos_list_events ──────────────────────────────────────────
  server.registerTool(
    "playaos_list_events",
    {
      title: "List Burning Man events",
      annotations: READS,
      description:
        "List official Burning Man playa events. Optional `query` is a full-text search over event title, description, and the name of the hosting camp. Optional `year` defaults to the current year. Filter server-side instead of asking for everything: `eventType` (exact label — `playaos_playa_stats` lists the valid labels), `day` (YYYY-MM-DD, playa-local), and `startHourFrom`/`startHourTo` (playa-local hour window [from, to); from > to wraps midnight, so 22→2 means late-night). `limit` trims the response (default 50 — ask for 10 when 10 will do). Returns matches plus the total count; when a year has no published events yet, `note` explains why and points at the most recent year that does.",
      inputSchema: {
        query: z.string().optional(),
        year: z.number().int().optional(),
        eventType: z.string().optional(),
        day: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
          .optional(),
        startHourFrom: z.number().int().min(0).max(23).optional(),
        startHourTo: z.number().int().min(0).max(23).optional(),
        limit: z.number().int().min(1).max(RESULT_LIMIT).optional(),
      },
      _meta: eventsMeta,
    },
    async (input) => {
      // Validate outside safeWidgetHandler: its catch sanitizes to a generic
      // "Internal error", which would hide the correction the agent needs.
      if ((input.startHourFrom === undefined) !== (input.startHourTo === undefined)) {
        return toolError("startHourFrom and startHourTo must be provided together");
      }
      if (input.startHourFrom !== undefined && input.startHourFrom === input.startHourTo) {
        return toolError("startHourFrom and startHourTo must differ — [x, x) is an empty window");
      }
      return safeWidgetHandler(eventsMeta, async () => {
        const year = input.year ?? currentBmYear();
        const { items, total, availability } = await listBmEvents({
          year,
          query: input.query,
          eventType: input.eventType,
          day: input.day,
          startHourFrom: input.startHourFrom,
          startHourTo: input.startHourTo,
          limit: input.limit ?? RESULT_LIMIT,
        });
        return {
          events: items,
          total,
          year,
          note: describeAvailability(availability, "event", year),
        };
      });
    },
  );

  // ─── playaos_list_art ─────────────────────────────────────────────
  server.registerTool(
    "playaos_list_art",
    {
      title: "List Burning Man art installations",
      annotations: READS,
      description:
        "List official Burning Man art installations. Optional `query` is a full-text search over name, artist, and description. Optional `year` defaults to the current year. Returns up to 50 matches plus the total count; when a year has no published art yet, `note` explains why and points at the most recent year that does.",
      inputSchema: {
        query: z.string().optional(),
        year: z.number().int().optional(),
      },
      _meta: artMeta,
    },
    async (input) =>
      safeWidgetHandler(artMeta, async () => {
        const year = input.year ?? currentBmYear();
        const { items, total, availability } = await listBmArt({ year, query: input.query, limit: RESULT_LIMIT });
        return { art: items, total, year, note: describeAvailability(availability, "art", year) };
      }),
  );

  // ─── playaos_list_bm_camps ────────────────────────────────────────
  server.registerTool(
    "playaos_list_bm_camps",
    {
      title: "List registered Burning Man theme camps",
      annotations: READS,
      // Worded to keep an agent from conflating this with playaos_list_camp_directory:
      // this is the official BRC registry of every theme camp, most of which have no
      // relationship to PlayaOS. The directory tool lists camps that run on PlayaOS.
      description:
        "Search the official Burning Man theme-camp registry — every camp registered with Black Rock City for a given year, whether or not it uses PlayaOS. Use this for questions about Burning Man camps in general. For camps that run on PlayaOS, use playaos_list_camp_directory instead. Optional `query` is a full-text search over camp name, description, and hometown; `accepting_campers` narrows to camps still taking new members; `year` defaults to the current year.",
      inputSchema: {
        query: z.string().optional(),
        year: z.number().int().optional(),
        accepting_campers: z.boolean().optional(),
      },
      _meta: bmCampsMeta,
    },
    async (input) =>
      safeWidgetHandler(bmCampsMeta, async () => {
        const year = input.year ?? currentBmYear();
        const { items, total, availability } = await listBmCamps({
          year,
          query: input.query,
          limit: RESULT_LIMIT,
          acceptingCampersOnly: input.accepting_campers,
        });
        return { camps: items, total, year, note: describeAvailability(availability, "camp", year) };
      }),
  );

  // ─── playaos_similar_camps ────────────────────────────────────────
  // Compact cards only (D7): {uid, name, score, why} is ~40 tokens versus ~130
  // for a full row, and these are browse surfaces where the agent will fan out.
  server.registerTool(
    "playaos_similar_camps",
    {
      title: "Find Burning Man camps similar to a given camp",
      annotations: READS,
      description:
        "Given a Burning Man theme camp's `uid` (from playaos_list_bm_camps), find other camps for that year whose descriptions are semantically closest. Ranked by embedding similarity, not by shared events — camps that sound alike, not camps that co-host. Returns compact cards with a `score` (cosine similarity — higher is closer; typically 0-1 for these descriptions, though the metric permits negatives) and `why` explaining the match. `year` defaults to the current year; `limit` defaults to 10.",
      inputSchema: {
        uid: z.string(),
        year: z.number().int().optional(),
        limit: z.number().int().min(1).max(25).optional(),
      },
      _meta: bmCampsMeta,
    },
    async (input) =>
      safeWidgetHandler(bmCampsMeta, async () => {
        const year = input.year ?? currentBmYear();
        const { items, availability } = await listSimilarBmCamps({
          year,
          seedUid: input.uid,
          limit: input.limit ?? 10,
        });
        return {
          camps: items.map((c) => ({ uid: c.uid, name: c.name, score: c.score, why: c.why })),
          total: items.length,
          year,
          note: describeSimilarAvailability(availability, "camp", input.uid, year),
        };
      }),
  );

  // ─── playaos_similar_events ───────────────────────────────────────
  server.registerTool(
    "playaos_similar_events",
    {
      title: "Find Burning Man events similar to a given event",
      annotations: READS,
      description:
        "Given a Burning Man event's `uid` (from playaos_list_events), find other events that year whose descriptions are semantically closest. Ranked by embedding similarity. Returns compact cards with a `score` (cosine similarity — higher is closer; typically 0-1 for these descriptions, though the metric permits negatives) and `why`, which notes when a match also shares the seed's event type or host camp. `year` defaults to the current year; `limit` defaults to 10.",
      inputSchema: {
        uid: z.string(),
        year: z.number().int().optional(),
        limit: z.number().int().min(1).max(25).optional(),
      },
      _meta: eventsMeta,
    },
    async (input) =>
      safeWidgetHandler(eventsMeta, async () => {
        const year = input.year ?? currentBmYear();
        const { items, availability } = await listSimilarBmEvents({
          year,
          seedUid: input.uid,
          limit: input.limit ?? 10,
        });
        return {
          events: items.map((e) => ({
            uid: e.uid,
            title: e.title,
            camp: e.hostedByCampName,
            score: e.score,
            why: e.why,
          })),
          total: items.length,
          year,
          note: describeSimilarAvailability(availability, "event", input.uid, year),
        };
      }),
  );

  // ─── playaos_get_packing_template ─────────────────────────────────
  server.registerTool(
    "playaos_get_packing_template",
    {
      title: "Get the Burning Man packing list",
      annotations: READS,
      description:
        "Get the curated PlayaOS Burning Man packing list, grouped by category. Pass `shelter` to narrow it to " +
        "what your shelter actually needs — an RV camper does not need rebar and a tent camper does not need a " +
        "grey water tank. Omitted means unfiltered.",
      inputSchema: {
        shelter: z.enum(SHELTER_TYPES).optional(),
      },
      _meta: packingMeta,
    },
    async (input) =>
      safeWidgetHandler(packingMeta, async () => {
        const items = await getPackingTemplate(input.shelter ?? null);
        return { categories: groupByCategory(items), shelter: input.shelter ?? null };
      }),
  );

  // ─── playaos_list_camp_directory ──────────────────────────────────
  server.registerTool(
    "playaos_list_camp_directory",
    {
      title: "List public camps",
      annotations: READS,
      description:
        "Browse the public PlayaOS camp directory (camps that opted into a public profile). Optional `community` (slug) and `query` (fuzzy name) filters.",
      inputSchema: {
        community: z.string().optional(),
        query: z.string().optional(),
      },
      _meta: directoryMeta,
    },
    async (input) =>
      safeWidgetHandler(directoryMeta, async () => {
        const camps = await listPublicCamps({ communitySlug: input.community, query: input.query });
        return { camps: camps.slice(0, RESULT_LIMIT), total: camps.length };
      }),
  );

  // ─── playaos_search_listings ──────────────────────────────────────
  server.registerTool(
    "playaos_search_listings",
    {
      title: "Search the marketplace",
      annotations: READS,
      description:
        "Search the public PlayaOS marketplace (Burning Man classifieds). Optional `query` (full-text over title + body) and `category` filters. Returns up to 50 active listings.",
      inputSchema: {
        query: z.string().optional(),
        category: z.string().optional(),
      },
      _meta: listingsMeta,
    },
    async (input) =>
      safeWidgetHandler(listingsMeta, async () => ({
        listings: await listPublicListings({ query: input.query, category: input.category, limit: RESULT_LIMIT }),
      })),
  );

  // ─── playaos_playa_stats ──────────────────────────────────────────
  // Orientation in one small call (PLA-1016): "what's the shape of the week"
  // costs ~200 tokens here vs ~6.5k for an unfiltered list call. Plain
  // structured data, no widget — this is for the model, not a UI.
  server.registerTool(
    "playaos_playa_stats",
    {
      title: "Burning Man event statistics",
      annotations: READS,
      description:
        "Aggregate statistics for a Burning Man year: totals (events/camps/art), event count per type (the valid `eventType` filter labels for `playaos_list_events`), occurrence count per playa-local start hour, and the camps hosting the most events. Call this before listing when the question is about the overall shape of the week rather than specific events.",
      inputSchema: {
        year: z.number().int().optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    async (input) => {
      try {
        const year = input.year ?? currentBmYear();
        const stats = await bmPlayaStats(year);
        const value = {
          year: stats.year,
          totals: stats.totals,
          eventTypes: stats.eventTypes,
          startHours: stats.startHours,
          topHostCamps: stats.topHostCamps,
          note: describeAvailability(stats.availability, "event", year),
        };
        // Compact JSON on purpose — this tool exists to save tokens.
        return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
      } catch (err) {
        return toolError(sanitizeError(err));
      }
    },
  );

  // ─── search / fetch (ChatGPT Deep Research) ───────────────────────
  // Deep Research requires these EXACT tool names + result shapes. Unlike the
  // gift-layer tools above, these are plain structured data (no widget meta):
  // the `{results}` / `{id,title,text,url,metadata}` object is returned as
  // `structuredContent` AND a JSON text block. Errors sanitize the same way.

  server.registerTool(
    "search",
    {
      title: "Search PlayaOS",
      annotations: READS,
      description:
        "Search PlayaOS public data (Burning Man events + art, the public camp directory, and the marketplace). Returns matching results with an opaque id, title, and url; pass an id to `fetch` for the full record.",
      inputSchema: {
        query: z.string(),
      },
      _meta: requiredAccountToolMeta(),
    },
    async (input) => {
      try {
        const value = await searchResources(input.query);
        return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], structuredContent: value };
      } catch (err) {
        return toolError(sanitizeError(err));
      }
    },
  );

  server.registerTool(
    "fetch",
    {
      title: "Fetch a PlayaOS resource",
      annotations: READS,
      description:
        "Fetch the full record for a single PlayaOS resource by the opaque `id` returned from `search` (e.g. `event:<uid>`, `art:<uid>`, `camp:<slug>`, `listing:<id>`).",
      inputSchema: {
        id: z.string(),
      },
      _meta: requiredAccountToolMeta(),
    },
    async (input) => {
      try {
        const value = await fetchResource(input.id);
        return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], structuredContent: value };
      } catch (err) {
        return toolError(sanitizeError(err));
      }
    },
  );
}

/** The widget renders categories, so regroup the flat resolved list for it. */
function groupByCategory(
  items: ResolvedItem[],
): Array<{ name: string; items: Array<{ name: string; notes: string | null }> }> {
  const byCategory = new Map<string, Array<{ name: string; notes: string | null }>>();
  for (const item of items) {
    const bucket = byCategory.get(item.category) ?? [];
    bucket.push({ name: item.name, notes: item.notes });
    byCategory.set(item.category, bucket);
  }
  return [...byCategory].map(([name, catItems]) => ({ name, items: catItems }));
}
