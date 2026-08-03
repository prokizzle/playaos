/**
 * Public-data MCP tools for the gift layer (PLA-848 / M2).
 *
 * These wrap the same public data as the
 * `/api/public/*` REST surface (Burning Man events + art, the canonical
 * packing list, the public camp directory). The hosted `/mcp` transport
 * requires a PlayaOS account, while registration stays isolated from the
 * per-org private tools.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  currentBmYear,
  DEFAULT_PACKING_LIST,
  describeAvailability,
  listBmArt,
  listBmCamps,
  listBmEvents,
  listPublicCamps,
  listPublicListings,
} from "@playa-os/db";
import { z } from "zod";

import { safeWidgetHandler, sanitizeError } from "../tool-helpers.js";
import { toolError } from "../tool-results.js";
import { fetchResource, searchResources } from "./public-search.js";
import { requiredAccountToolMeta } from "./security.js";
import {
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
  // Widget HTML resources consumed by the tools below (ChatGPT Apps SDK).
  registerWidgetResource(server, eventsWidget);
  registerWidgetResource(server, artWidget);
  registerWidgetResource(server, packingWidget);
  registerWidgetResource(server, directoryWidget);
  registerWidgetResource(server, listingsWidget);
  registerWidgetResource(server, bmCampsWidget);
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
      description:
        "List official Burning Man playa events. Optional `query` is a full-text search over event title, description, and the name of the hosting camp. Optional `year` defaults to the current year. Returns up to 50 matches plus the total count; when a year has no published events yet, `note` explains why and points at the most recent year that does.",
      inputSchema: {
        query: z.string().optional(),
        year: z.number().int().optional(),
      },
      _meta: eventsMeta,
    },
    async (input) =>
      safeWidgetHandler(eventsMeta, async () => {
        const year = input.year ?? currentBmYear();
        const { items, total, availability } = await listBmEvents({
          year,
          query: input.query,
          limit: RESULT_LIMIT,
        });
        return {
          events: items,
          total,
          year,
          note: describeAvailability(availability, "event", year),
        };
      }),
  );

  // ─── playaos_list_art ─────────────────────────────────────────────
  server.registerTool(
    "playaos_list_art",
    {
      title: "List Burning Man art installations",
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

  // ─── playaos_get_packing_template ─────────────────────────────────
  server.registerTool(
    "playaos_get_packing_template",
    {
      title: "Get the Burning Man packing list",
      description: "Get the canonical PlayaOS Burning Man packing list, grouped by category.",
      inputSchema: {},
      _meta: packingMeta,
    },
    async () => safeWidgetHandler(packingMeta, async () => ({ categories: DEFAULT_PACKING_LIST })),
  );

  // ─── playaos_list_camp_directory ──────────────────────────────────
  server.registerTool(
    "playaos_list_camp_directory",
    {
      title: "List public camps",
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

  // ─── search / fetch (ChatGPT Deep Research) ───────────────────────
  // Deep Research requires these EXACT tool names + result shapes. Unlike the
  // gift-layer tools above, these are plain structured data (no widget meta):
  // the `{results}` / `{id,title,text,url,metadata}` object is returned as
  // `structuredContent` AND a JSON text block. Errors sanitize the same way.

  server.registerTool(
    "search",
    {
      title: "Search PlayaOS",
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
