/**
 * Public-data MCP tools for the gift layer (PLA-848 / M2).
 *
 * Official Burning Man data is fetched on demand through a bounded cache.
 * Directory, packing and marketplace tools retain their independent data sources.
 * The hosted transport requires a PlayaOS account; registration remains isolated
 * from per-org private tools. See ADR-118.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import type { ResolvedItem } from "@playa-os/db";
import { getPackingTemplate, listPublicCamps, listPublicListings, SHELTER_TYPES } from "@playa-os/db";
import { readBmYear } from "@playa-os/shared/playa";
import { z } from "zod";

import { safeHandler, sanitizeError } from "../tool-helpers.js";
import { toolError } from "../tool-results.js";
import { READS, READS_EXTERNAL } from "./annotations.js";
import {
  bmPlayaStats,
  describeAvailability,
  getBmRecordByUid,
  listBmArt,
  listBmCamps,
  listBmEvents,
  listBmMutantVehicles,
} from "./burning-man.js";
import { fetchResource, searchResources } from "./public-search.js";
import { requiredAccountToolMeta } from "./security.js";
import { ALL_WIDGETS, registerWidgetResource } from "./widgets.js";

// Cap list responses so a single tool call doesn't dump thousands of rows into
// an AI client's context (the BM API returns ~2k events / ~300 art).
const RESULT_LIMIT = 50;
const paginationSchema = {
  limit: z.number().int().min(1).max(RESULT_LIMIT).optional(),
  offset: z.number().int().min(0).max(1_000_000).optional(),
};

export function registerPublicTools(server: McpServer): void {
  // Widget HTML resources consumed by the interactive packing-item tools in
  // public-read.ts / public-write.ts. None of the list/search tools below
  // carry widget `_meta` — a scrollable list of rows renders no better as a
  // ChatGPT widget than as tool JSON. `ALL_WIDGETS` is the single source of
  // truth so a new widget cannot be registered without this loop picking it up.
  for (const widget of ALL_WIDGETS) registerWidgetResource(server, widget);
  const publicMeta = requiredAccountToolMeta();

  // ─── playaos_list_events ──────────────────────────────────────────
  server.registerTool(
    "playaos_list_events",
    {
      title: "List Burning Man events",
      annotations: READS_EXTERNAL,
      description:
        "List official Burning Man playa events. Optional `query` is a keyword search over event title, description, and the name of the hosting camp. Optional `year` defaults to the latest year Burning Man has published (the current year, or the previous one until the current year is out); the response `year` is the year used. Filter the cached official data instead of asking for everything: `eventType` (label or abbreviation — `playaos_playa_stats` lists the valid labels), `day` (YYYY-MM-DD, playa-local; without `year`, its year is the one searched), and `startHourFrom`/`startHourTo` (playa-local hour window [from, to); from > to wraps midnight, so 22→2 means late-night). `offset` pages through matches using `nextOffset`; `limit` trims the response (default 50 — ask for 10 when 10 will do). Returns matches plus the total count; `note` includes data freshness and explains an empty upstream response.",
      inputSchema: {
        query: z.string().optional(),
        year: z.number().int().min(2009).max(2100).optional(),
        eventType: z.string().optional(),
        day: z.string().date("YYYY-MM-DD").optional(),
        startHourFrom: z.number().int().min(0).max(23).optional(),
        startHourTo: z.number().int().min(0).max(23).optional(),
        ...paginationSchema,
      },
      _meta: publicMeta,
    },
    async (input) => {
      // Validate outside safeHandler: its catch sanitizes to a generic
      // "Internal error", which would hide the correction the agent needs.
      if ((input.startHourFrom === undefined) !== (input.startHourTo === undefined)) {
        return toolError("startHourFrom and startHourTo must be provided together");
      }
      if (input.startHourFrom !== undefined && input.startHourFrom === input.startHourTo) {
        return toolError("startHourFrom and startHourTo must differ — [x, x) is an empty window");
      }
      // A day names its own year. Moving it back would report "no events" for an unpublished year.
      const requestedYear = input.year ?? (input.day ? Number(input.day.slice(0, 4)) : undefined);
      return safeHandler(() =>
        readBmYear(requestedYear, async (year) => {
          const { items, total, nextOffset, availability } = await listBmEvents({
            year,
            query: input.query,
            eventType: input.eventType,
            day: input.day,
            startHourFrom: input.startHourFrom,
            startHourTo: input.startHourTo,
            limit: input.limit ?? RESULT_LIMIT,
            offset: input.offset,
          });
          return {
            events: items,
            total,
            nextOffset,
            dataStatus: availability,
            year,
            note: describeAvailability(availability, "event", year),
          };
        }),
      );
    },
  );

  // ─── playaos_list_art ─────────────────────────────────────────────
  server.registerTool(
    "playaos_list_art",
    {
      title: "List Burning Man art installations",
      annotations: READS_EXTERNAL,
      description:
        "List official Burning Man art installations. Optional `query` is a keyword search over name, artist, and description. Optional `year` defaults to the latest year Burning Man has published (the current year, or the previous one until the current year is out); the response `year` is the year used. Filter by exact `category`/`program`, `guidedTours`, `selfGuidedTourMap`, or `needsVolunteers`. Use `limit` (1–50) and `offset`; follow `nextOffset` to retrieve more matches; `note` includes data freshness and explains an empty upstream response.",
      inputSchema: {
        query: z.string().optional(),
        ...paginationSchema,
        category: z.string().optional(),
        program: z.string().optional(),
        guidedTours: z.boolean().optional(),
        selfGuidedTourMap: z.boolean().optional(),
        needsVolunteers: z.boolean().optional(),
        year: z.number().int().min(2015).max(2100).optional(),
      },
      _meta: publicMeta,
    },
    async (input) =>
      safeHandler(() =>
        readBmYear(input.year, async (year) => {
          const { items, total, nextOffset, availability } = await listBmArt({
            ...input,
            year,
            limit: input.limit ?? RESULT_LIMIT,
          });
          return {
            art: items,
            total,
            nextOffset,
            dataStatus: availability,
            year,
            note: describeAvailability(availability, "art", year),
          };
        }),
      ),
  );

  // ─── playaos_list_bm_camps ────────────────────────────────────────
  server.registerTool(
    "playaos_list_bm_camps",
    {
      title: "List registered Burning Man theme camps",
      annotations: READS_EXTERNAL,
      // Worded to keep an agent from conflating this with playaos_list_camp_directory:
      // this is the official BRC registry of every theme camp, most of which have no
      // relationship to PlayaOS. The directory tool lists camps that run on PlayaOS.
      description:
        "Search the official Burning Man theme-camp registry — every camp registered with Black Rock City for a given year, whether or not it uses PlayaOS. Use this for questions about Burning Man camps in general. For camps that run on PlayaOS, use playaos_list_camp_directory instead. Optional `query` is a keyword search over camp name, description, and hometown; use `limit` (1–50) and `offset` with returned `nextOffset` for pagination; `accepting_campers` narrows to camps still taking new members; `year` defaults to the latest year Burning Man has published (the current year, or the previous one until the current year is out); the response `year` is the year used.",
      inputSchema: {
        query: z.string().optional(),
        ...paginationSchema,
        year: z.number().int().min(2015).max(2100).optional(),
        accepting_campers: z.boolean().optional(),
      },
      _meta: publicMeta,
    },
    async (input) =>
      safeHandler(() =>
        readBmYear(input.year, async (year) => {
          const { items, total, nextOffset, availability } = await listBmCamps({
            year,
            query: input.query,
            limit: input.limit ?? RESULT_LIMIT,
            offset: input.offset,
            acceptingCampersOnly: input.accepting_campers,
          });
          return {
            camps: items,
            total,
            nextOffset,
            dataStatus: availability,
            year,
            note: describeAvailability(availability, "camp", year),
          };
        }),
      ),
  );

  server.registerTool(
    "playaos_list_mutant_vehicles",
    {
      title: "List Burning Man mutant vehicles",
      annotations: READS_EXTERNAL,
      description:
        "Search official Burning Man mutant vehicles (art cars), available from 2026. Keyword query covers name, artist, description, hometown and tags. Optional tag is an exact case-insensitive tag. Year defaults to the latest year Burning Man has published (the current year, or the previous one until the current year is out); the response `year` is the year used. Use limit (1–50) and offset; nextOffset pages through all matches. dataStatus and note disclose source freshness. Contact emails are excluded.",
      inputSchema: {
        query: z.string().optional(),
        year: z.number().int().min(2026).max(2100).optional(),
        tag: z.string().optional(),
        ...paginationSchema,
      },
      _meta: publicMeta,
    },
    async (input) =>
      safeHandler(() =>
        readBmYear(input.year, async (year) => {
          const { items, total, nextOffset, availability } = await listBmMutantVehicles({ ...input, year });
          return {
            mutantVehicles: items,
            total,
            nextOffset,
            year,
            dataStatus: availability,
            note: describeAvailability(availability, "mutant vehicle", year),
          };
        }),
      ),
  );

  server.registerTool(
    "playaos_get_bm_resource",
    {
      title: "Get an official Burning Man record",
      annotations: READS_EXTERNAL,
      description:
        "Fetch one official event, art installation, camp or mutant vehicle by its exact UID from a list/search result. Uses the official UID endpoint, which identifies its own year; no implicit year substitution. resource is event, art, camp or mv. Camp/art/mv UIDs have 18 characters. Returns record with public metadata, host IDs for events, and dataStatus (ok or not_found); upstream failures are tool errors. Contact fields are excluded. This is the Burning Man registry, not the PlayaOS camp directory.",
      inputSchema: {
        resource: z.enum(["event", "art", "camp", "mv"]),
        uid: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
      },
      _meta: publicMeta,
    },
    async (input) =>
      safeHandler(async () => ({ resource: input.resource, ...(await getBmRecordByUid(input.resource, input.uid)) })),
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
      _meta: publicMeta,
    },
    async (input) =>
      safeHandler(async () => {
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
      _meta: publicMeta,
    },
    async (input) =>
      safeHandler(async () => {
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
        "Search the public PlayaOS marketplace (Burning Man classifieds). Optional `query` (keyword over title + body) and `category` filters. Returns up to 50 active listings.",
      inputSchema: {
        query: z.string().optional(),
        category: z.string().optional(),
      },
      _meta: publicMeta,
    },
    async (input) =>
      safeHandler(async () => ({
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
      annotations: READS_EXTERNAL,
      description:
        "Aggregate statistics for one Burning Man year. Optional `year` defaults to the latest year with published events; the response `year` is the year used for every total. Returns totals (events/camps/art/mutant vehicles; null means an unsupported year, or an optional source that is unavailable or has not published that year; inspect per-source dataStatus to distinguish them), event count per type (the valid `eventType` filter labels for `playaos_list_events`), occurrence count per playa-local start hour, and the camps hosting the most events. Call this before listing when the question is about the overall shape of the week rather than specific events.",
      inputSchema: {
        year: z.number().int().min(2009).max(2100).optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    async (input) => {
      try {
        const stats = await readBmYear(input.year, bmPlayaStats);
        const value = {
          year: stats.year,
          totals: stats.totals,
          dataStatus: stats.dataStatus,
          eventTypes: stats.eventTypes,
          startHours: stats.startHours,
          topHostCamps: stats.topHostCamps,
          note: describeAvailability(stats.availability, "event", stats.year),
        };
        // Compact JSON on purpose — this tool exists to save tokens.
        return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
      } catch (err) {
        return toolError(sanitizeError(err));
      }
    },
  );

  // ─── search / fetch (ChatGPT Deep Research) ───────────────────────
  // Deep Research requires these EXACT tool names + result shapes: the
  // `{results}` / `{id,title,text,url,metadata}` object is returned as
  // `structuredContent` AND a JSON text block. Errors sanitize the same way.

  server.registerTool(
    "search",
    {
      title: "Search PlayaOS",
      annotations: READS_EXTERNAL,
      description:
        "Search PlayaOS public data (Burning Man events, art, official camps and mutant vehicles, the public PlayaOS camp directory, and the marketplace). Without `year`, each official source uses its own latest published year, reported as `dataStatus.<source>.year`. Returns matching results with an opaque id, title, and url; pass an id to `fetch` for the full record.",
      inputSchema: {
        query: z.string(),
        year: z.number().int().min(2009).max(2100).optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    async (input) => {
      try {
        const value = await searchResources(input.query, input.year);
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
      annotations: READS_EXTERNAL,
      description:
        "Fetch the full record for a single PlayaOS resource by the opaque `id` returned from `search` (e.g. `event:<year>:<uid>`, `art:<year>:<uid>`, `bm-camp:<year>:<uid>`, `mv:<year>:<uid>`, `camp:<slug>`, `listing:<id>`).",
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

/** Regroup the flat resolved packing-template list by category for the response. */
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
