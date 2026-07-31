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
import { DEFAULT_PACKING_LIST, listPublicCamps, listPublicListings } from "@playa-os/db";
import { fetchPlayaArt, fetchPlayaEvents } from "@playa-os/shared/playa";
import { z } from "zod";

import { safeWidgetHandler, sanitizeError } from "../tool-helpers.js";
import { toolError } from "../tool-results.js";
import { fetchResource, searchResources } from "./public-search.js";
import { requiredAccountToolMeta } from "./security.js";
import {
  artWidget,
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
  const eventsMeta = widgetToolMeta(eventsWidget);
  const artMeta = widgetToolMeta(artWidget);
  const packingMeta = widgetToolMeta(packingWidget);
  const directoryMeta = widgetToolMeta(directoryWidget);
  const listingsMeta = widgetToolMeta(listingsWidget);

  // ─── playaos_list_events ──────────────────────────────────────────
  server.registerTool(
    "playaos_list_events",
    {
      title: "List Burning Man events",
      description:
        "List Burning Man playa events for the current year. Optional `query` filters by title, description, or hosting camp. Returns up to 50 matches plus the total count.",
      inputSchema: {
        query: z.string().optional(),
      },
      _meta: eventsMeta,
    },
    async (input) =>
      safeWidgetHandler(eventsMeta, async () => {
        const all = await fetchPlayaEvents();
        const q = input.query?.toLowerCase();
        const filtered = q
          ? all.filter(
              (e) =>
                e.title.toLowerCase().includes(q) ||
                (e.description ?? "").toLowerCase().includes(q) ||
                (e.hosted_by_camp ?? "").toLowerCase().includes(q),
            )
          : all;
        return { events: filtered.slice(0, RESULT_LIMIT), total: filtered.length };
      }),
  );

  // ─── playaos_list_art ─────────────────────────────────────────────
  server.registerTool(
    "playaos_list_art",
    {
      title: "List Burning Man art installations",
      description:
        "List Burning Man art installations for the current year. Optional `query` filters by name, artist, or description. Returns up to 50 matches plus the total count.",
      inputSchema: {
        query: z.string().optional(),
      },
      _meta: artMeta,
    },
    async (input) =>
      safeWidgetHandler(artMeta, async () => {
        const all = await fetchPlayaArt();
        const q = input.query?.toLowerCase();
        const filtered = q
          ? all.filter(
              (a) =>
                a.name.toLowerCase().includes(q) ||
                (a.artist ?? "").toLowerCase().includes(q) ||
                (a.description ?? "").toLowerCase().includes(q),
            )
          : all;
        return { art: filtered.slice(0, RESULT_LIMIT), total: filtered.length };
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
