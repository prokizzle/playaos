/**
 * Authenticated public MCP READ tools (PLA-961 / ADR-055 Slice 1). Like the
 * write tools in `public-write.ts` they act AS a gift-layer account, but they
 * only read the caller's OWN data, so they funnel through `withAccount` (account
 * required, no write scope, no write-rate-limit) instead of `withAccountWrite`.
 *
 * The transport host (`withMcpAuth` in services/api/app/mcp/route.ts) resolves
 * the account — a personal `pk_user_*` key OR an audience-bound Supabase OAuth
 * token — onto `ctx.http.authInfo.extra.supabaseUserId` (SDK v2 context shape).
 */

import type { McpServer } from "@modelcontextprotocol/server";
import {
  COMMUNITY_PACKING_LIST,
  currentBmYear,
  getResolvedPackingItem,
  getResolvedPackingList,
  type JoinablePackingSource,
  listContainersWithCounts,
  listListingsByOwner,
  listPackingByPlacement,
  listPackingSources,
  SHELTER_TYPES,
  toPackingItemCard,
} from "@playa-os/db";
import { z } from "zod";

import { safeHandler, safeWidgetHandler } from "../tool-helpers.js";
import { withAccount } from "./account-auth.js";
import { READS } from "./annotations.js";
import { requiredAccountToolMeta } from "./security.js";
import { packingItemWidget, widgetToolMeta } from "./widgets.js";

const packingItemMeta = widgetToolMeta(packingItemWidget, { interactive: true });

export function registerPublicReadTools(server: McpServer): void {
  // ─── playaos_my_listings ──────────────────────────────────────────
  server.registerTool(
    "playaos_my_listings",
    {
      title: "List your marketplace listings",
      annotations: READS,
      description:
        "List the marketplace listings you posted (any status). Requires your personal account (a pk_user_* API key or an OAuth connector).",
      inputSchema: {},
      _meta: requiredAccountToolMeta(),
    },
    (_input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const listings = await listListingsByOwner(account.supabaseUserId);
          return { listings };
        }),
      ),
  );

  // ─── playaos_my_packing_list ──────────────────────────────────────
  // The one packing-list read tool: the curated base plus any sources you've joined (via
  // playaos_join_packing_source) plus your own items — minus anything you've hidden — with
  // your have/need/packed status on each, filtered to your shelter type when known.
  // `playaos_add_packing_item`, `playaos_set_packing_item_status`, and
  // `playaos_hide_packing_item` (public-write.ts) all act on this same composed view, keyed
  // by the `slug` this tool returns — there is no separate "personal items" list to fetch or
  // reconcile.
  //
  // orgId is deliberately null here, not resolved from the account: a personal (gift-layer)
  // account can hold a profile in zero, one, or several camps (per-org, via `profiles`), so
  // there is no single camp to guess. Camp-scoped data goes through the `playaos_my_camps` +
  // `orgSlug` pattern — use `playaos_camp_packing_list` (PLA-1209) once a camp is picked.
  server.registerTool(
    "playaos_my_packing_list",
    {
      title: "Your packing list",
      annotations: READS,
      description:
        "Your packing list as data for you (the model): the curated base plus any sources you've joined " +
        "(playaos_join_packing_source) plus your own items, minus hides, with status and container placement " +
        "(`containerId` / `containerName`) on each. Filtered to your shelter type when known. Does not include " +
        "camp-added items (use playaos_camp_packing_list after playaos_my_camps). No multi-item UI widget — for a ChatGPT card " +
        "with status buttons, pick one `slug` and call playaos_show_packing_item or playaos_set_packing_item_status. " +
        "Requires personal account (pk_user_* or OAuth).",
      inputSchema: {
        year: z.number().int().optional(),
        shelter: z.enum(SHELTER_TYPES).optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const year = input.year ?? currentBmYear();
          const items = await getResolvedPackingList({
            supabaseUserId: account.supabaseUserId,
            orgId: null,
            year,
            // No camp, so no event to read a shelter assignment from: explicit shelter or the account preference.
            shelterScope: { kind: "none" },
            shelter: input.shelter ?? null,
          });
          return { items, year, total: items.length };
        }),
      ),
  );

  // ─── playaos_list_containers ──────────────────────────────────────
  server.registerTool(
    "playaos_list_containers",
    {
      title: "List your packing containers",
      annotations: READS,
      description:
        "List the bags/totes/boxes you use for packing, with how many items are placed in each for the year. " +
        "Size and description are freeform (no capacity enforcement). Requires personal account.",
      inputSchema: {
        year: z.number().int().optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const year = input.year ?? currentBmYear();
          const rows = await listContainersWithCounts(account.supabaseUserId, year);
          return {
            year,
            containers: rows.map((row) => ({
              id: row.id,
              name: row.name,
              type: row.type,
              size: row.size,
              description: row.notes,
              itemCount: row.itemCount,
            })),
          };
        }),
      ),
  );

  // ─── playaos_list_packed_items ────────────────────────────────────
  server.registerTool(
    "playaos_list_packed_items",
    {
      title: "List packed or unpacked packing items",
      annotations: READS,
      description:
        "Your composed packing list filtered by physical placement: `packed` = in a container, `unpacked` = not in any. " +
        "Optional `containerId` lists only that bag. Placement is separate from triage status — this filter uses " +
        "containers, not have/need/packed status alone. Requires personal account.",
      inputSchema: {
        filter: z.enum(["packed", "unpacked"]).optional(),
        containerId: z.string().uuid().optional(),
        year: z.number().int().optional(),
        shelter: z.enum(SHELTER_TYPES).optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const year = input.year ?? currentBmYear();
          const items = await listPackingByPlacement({
            supabaseUserId: account.supabaseUserId,
            year,
            shelter: input.shelter ?? null,
            filter: input.filter,
            containerId: input.containerId,
          });
          return { items, year, total: items.length };
        }),
      ),
  );

  // ─── playaos_show_packing_item ────────────────────────────────────
  server.registerTool(
    "playaos_show_packing_item",
    {
      title: "Show one packing-list item",
      annotations: READS,
      description:
        "Open a single packing-list item by `slug` (from playaos_my_packing_list) as a ChatGPT widget card with " +
        "have/need/nope/packed/camp_has and hide actions. Use this for UI triage one item at a time — do not dump the full " +
        "list into a widget. Requires personal account (pk_user_* or OAuth).",
      inputSchema: {
        slug: z.string().min(1).max(200),
        year: z.number().int().optional(),
        shelter: z.enum(SHELTER_TYPES).optional(),
      },
      _meta: packingItemMeta,
    },
    (input, extra) =>
      withAccount(extra, (account) =>
        safeWidgetHandler(packingItemMeta, async () => {
          const year = input.year ?? currentBmYear();
          const item = await getResolvedPackingItem({
            supabaseUserId: account.supabaseUserId,
            slug: input.slug,
            year,
            shelter: input.shelter ?? null,
            includeHidden: true,
          });
          if (!item) {
            throw new Error(`Packing item not found: ${input.slug}`);
          }
          // includeHidden may return a user-hidden row — surface that on the card.
          const visible = await getResolvedPackingItem({
            supabaseUserId: account.supabaseUserId,
            slug: input.slug,
            year,
            shelter: input.shelter ?? null,
          });
          return toPackingItemCard(item, year, { hidden: !visible });
        }),
      ),
  );

  // ─── playaos_list_packing_sources ──────────────────────────────────
  const COMMUNITY_ITEM_COUNT = COMMUNITY_PACKING_LIST.reduce((n, c) => n + c.items.length, 0);
  const PACKING_SOURCE_INFO: Record<JoinablePackingSource, { name: string; description: string }> = {
    community: {
      name: "Community list",
      description:
        `${COMMUNITY_ITEM_COUNT} items from "Burning Man Packing List" by Jessie Newburn. More thorough than the curated base, ` +
        "but not cited or reviewed the same way — some advice is stated as fact where sources disagree.",
    },
  };

  server.registerTool(
    "playaos_list_packing_sources",
    {
      title: "List packing-list sources",
      annotations: READS,
      description:
        "List the additional packing-list sources you can join, and whether you already have. The curated base " +
        "is always included in playaos_my_packing_list; joining a source here adds its items too. Requires your " +
        "personal account (a pk_user_* API key or an OAuth connector).",
      inputSchema: {},
      _meta: requiredAccountToolMeta(),
    },
    (_input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const states = await listPackingSources(account.supabaseUserId);
          const sources = states.map((s) => ({ source: s.source, joined: s.joined, ...PACKING_SOURCE_INFO[s.source] }));
          return { sources };
        }),
      ),
  );
}
