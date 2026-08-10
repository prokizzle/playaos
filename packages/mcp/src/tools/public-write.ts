/**
 * Authenticated public MCP tools (M6.8). These act AS a gift-layer account.
 * OAuth tokens and personal `pk_user_*` keys are verified by the transport host
 * (`withMcpAuth` in
 * services/api/app/mcp/route.ts), which puts the resolved account on
 * `ctx.http.authInfo.extra.supabaseUserId` and the granted scopes on
 * `ctx.http.authInfo.scopes` (SDK v2 context shape).
 *
 * Every write funnels through the shared `withAccountWrite` guard
 * (`account-auth.ts`), which fails closed on a missing account, asserts the
 * write scope (a read-only key is rejected by EVERY write tool), and applies a
 * per-account write rate limit — so the guard can't be forgotten on the next
 * write tool.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import {
  createListing,
  createPersonalItem,
  currentBmYear,
  hidePackingItem,
  JOINABLE_PACKING_SOURCES,
  joinPackingSource,
  leavePackingSource,
  PACKING_ITEM_STATUSES,
  setPackingItemStatus,
  unhidePackingItem,
  voteOnCatalogItem,
} from "@playa-os/db";
import { z } from "zod";

import { safeHandler } from "../tool-helpers.js";
import { toolError } from "../tool-results.js";
import { withAccountWrite } from "./account-auth.js";
import { CREATES, UPDATES } from "./annotations.js";
import { requiredAccountToolMeta } from "./security.js";

const LISTING_CATEGORIES = [
  "for_sale",
  "free",
  "wanted",
  "services",
  "gigs",
  "housing",
  "lost_found",
  "rides",
  "community",
  "missed_connections",
] as const;

const REQUIRES_EMAIL = "This tool requires your account to have an email address before creating a listing.";
const REPLY_EMAIL_MISMATCH = "replyEmail must match the email address on your account.";

function emailsMatch(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function registerPublicWriteTools(server: McpServer): void {
  // ─── playaos_create_listing ───────────────────────────────────────
  server.registerTool(
    "playaos_create_listing",
    {
      title: "Post a marketplace listing",
      annotations: CREATES,
      description:
        "Create a public marketplace listing as your account. Requires OAuth or a personal pk_user_* API key. Returns the new listing id.",
      inputSchema: {
        category: z.enum(LISTING_CATEGORIES),
        title: z.string().min(1).max(100),
        body: z.string().min(1).max(5000),
        replyEmail: z.string().email().describe("Where interested people reply to you"),
        price: z.number().int().nonnegative().optional().describe("Price in whole dollars"),
        location: z.string().max(200).optional(),
        subcategory: z.string().max(100).optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, async (account) => {
        if (!account.email) return toolError(REQUIRES_EMAIL);
        const accountEmail = account.email;
        if (!emailsMatch(input.replyEmail, accountEmail)) return toolError(REPLY_EMAIL_MISMATCH);
        return safeHandler(async () => {
          const { id } = await createListing(
            { supabaseUserId: account.supabaseUserId },
            {
              category: input.category,
              title: input.title,
              body: input.body,
              replyEmail: accountEmail,
              price: input.price ?? null,
              location: input.location ?? null,
              subcategory: input.subcategory ?? null,
            },
          );
          return { listingId: id };
        });
      }),
  );

  // ─── playaos_vote_packing_item ────────────────────────────────────
  server.registerTool(
    "playaos_vote_packing_item",
    {
      title: "Vote on a packing catalog item",
      annotations: UPDATES,
      description:
        "Up- or down-vote a crowdsourced packing catalog item (value 1 or -1). Your vote is changeable, not stackable. Requires OAuth or a personal pk_user_* API key.",
      inputSchema: {
        catalogItemId: z.string().uuid(),
        value: z.union([z.literal(1), z.literal(-1)]),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          await voteOnCatalogItem(account.supabaseUserId, input.catalogItemId, input.value);
          return { ok: true };
        }),
      ),
  );

  // ─── playaos_add_packing_item ─────────────────────────────────────
  server.registerTool(
    "playaos_add_packing_item",
    {
      title: "Add an item to your packing list",
      annotations: CREATES,
      description:
        "Add an item to your personal packing list. Requires OAuth or a personal pk_user_* API key. Returns the new item id.",
      inputSchema: {
        name: z.string().min(1).max(120),
        category: z.string().min(1).max(60),
        qty: z.number().int().min(1).optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          const { id } = await createPersonalItem(account.supabaseUserId, {
            name: input.name,
            category: input.category,
            qty: input.qty ?? 1,
          });
          return { itemId: id };
        }),
      ),
  );

  // ─── playaos_set_packing_item_status ────────────────────────────────
  server.registerTool(
    "playaos_set_packing_item_status",
    {
      title: "Update your status on a packing item",
      annotations: UPDATES,
      description:
        "Set have/need/nope/packed on any item in your packing list — the curated base, something your camp " +
        "added, or your own item. Use the `slug` from playaos_my_packing_list. Requires OAuth or a personal " +
        "pk_user_* API key.",
      inputSchema: {
        slug: z.string().min(1).max(200),
        status: z.enum(PACKING_ITEM_STATUSES),
        year: z.number().int().optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          const year = input.year ?? currentBmYear();
          await setPackingItemStatus(account.supabaseUserId, input.slug, year, input.status);
          return { ok: true };
        }),
      ),
  );

  // ─── playaos_hide_packing_item ──────────────────────────────────────
  server.registerTool(
    "playaos_hide_packing_item",
    {
      title: "Remove an item from your packing list",
      annotations: UPDATES,
      description:
        "Remove an item from your packing list without deleting it from the base or your camp's list — it just " +
        "stops showing up for you. Use the `slug` from playaos_my_packing_list. Requires OAuth or a personal " +
        "pk_user_* API key.",
      inputSchema: {
        slug: z.string().min(1).max(200),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          await hidePackingItem(account.supabaseUserId, input.slug);
          return { ok: true };
        }),
      ),
  );

  // ─── playaos_unhide_packing_item ────────────────────────────────────
  server.registerTool(
    "playaos_unhide_packing_item",
    {
      title: "Restore an item to your packing list",
      annotations: UPDATES,
      description:
        "Undo playaos_hide_packing_item — the item reappears in your resolved packing list. Requires OAuth or a " +
        "personal pk_user_* API key.",
      inputSchema: {
        slug: z.string().min(1).max(200),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          await unhidePackingItem(account.supabaseUserId, input.slug);
          return { ok: true };
        }),
      ),
  );

  // ─── playaos_join_packing_source ────────────────────────────────────
  server.registerTool(
    "playaos_join_packing_source",
    {
      title: "Add a packing-list source to your list",
      annotations: UPDATES,
      description:
        "Opt into an additional packing-list source so its items appear in playaos_my_packing_list alongside " +
        "the curated base. See playaos_list_packing_sources for what's available. Requires OAuth or a personal " +
        "pk_user_* API key.",
      inputSchema: {
        source: z.enum(JOINABLE_PACKING_SOURCES),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          await joinPackingSource(account.supabaseUserId, input.source);
          return { ok: true };
        }),
      ),
  );

  // ─── playaos_leave_packing_source ───────────────────────────────────
  server.registerTool(
    "playaos_leave_packing_source",
    {
      title: "Remove a packing-list source from your list",
      annotations: UPDATES,
      description:
        "Undo playaos_join_packing_source — that source's items stop appearing in playaos_my_packing_list. " +
        "Requires OAuth or a personal pk_user_* API key.",
      inputSchema: {
        source: z.enum(JOINABLE_PACKING_SOURCES),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          await leavePackingSource(account.supabaseUserId, input.source);
          return { ok: true };
        }),
      ),
  );
}
