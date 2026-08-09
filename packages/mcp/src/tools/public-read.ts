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
import { currentBmYear, getResolvedPackingList, listListingsByOwner, SHELTER_TYPES } from "@playa-os/db";
import { z } from "zod";

import { safeHandler } from "../tool-helpers.js";
import { withAccount } from "./account-auth.js";
import { READS } from "./annotations.js";
import { requiredAccountToolMeta } from "./security.js";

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
  // The one packing-list read tool: the curated base plus your own items — minus anything
  // you've hidden — with your have/need/packed status on each, filtered to your shelter type
  // when known. `playaos_add_packing_item`, `playaos_set_packing_item_status`, and
  // `playaos_hide_packing_item` (public-write.ts) all act on this same composed view, keyed
  // by the `slug` this tool returns — there is no separate "personal items" list to fetch or
  // reconcile.
  //
  // orgId is deliberately null here, not resolved from the account: a personal (gift-layer)
  // account can hold a profile in zero, one, or several camps (per-org, via `profiles`), so
  // there is no single camp to guess. Camp-scoped data goes through the `playaos_my_camps` +
  // `orgSlug` pattern (camp-admin.ts) once one is picked explicitly — this tool never guesses
  // it, and camp packing additions are out of scope until a camp-scoped packing tool exists.
  server.registerTool(
    "playaos_my_packing_list",
    {
      title: "Your packing list",
      annotations: READS,
      description:
        "Your packing list: the curated base plus your own items, minus anything you've hidden, with your " +
        "have/need/packed status on each. Filtered to your shelter type when we can determine it. Does not " +
        "include anything your camp added — that goes through camp-scoped tools once you've selected a camp via " +
        "playaos_my_camps. Requires your personal account (a pk_user_* API key or an OAuth connector).",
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
            shelter: input.shelter ?? null,
          });
          return { items, year, total: items.length };
        }),
      ),
  );
}
