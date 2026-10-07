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
  CONTAINER_TYPES,
  createContainer,
  createListing,
  createPersonalItem,
  currentBmYear,
  deleteContainer,
  getResolvedPackingItem,
  hidePackingItem,
  JOINABLE_PACKING_SOURCES,
  joinPackingSource,
  leavePackingSource,
  PACKING_ITEM_CARD_ACTIONS,
  PACKING_ITEM_STATUSES,
  placePackingItem,
  setPackingItemStatus,
  toPackingItemCard,
  unhidePackingItem,
  unpackPackingItem,
  updateContainer,
  voteOnCatalogItem,
} from "@playa-os/db";
import { z } from "zod";

import { safeHandler, safeWidgetHandler } from "../tool-helpers.js";
import { toolError } from "../tool-results.js";
import { withAccountWrite } from "./account-auth.js";
import { CREATES, UPDATES } from "./annotations.js";
import { requiredAccountToolMeta } from "./security.js";
import { packingItemWidget, widgetToolMeta } from "./widgets.js";

const packingItemMeta = widgetToolMeta(packingItemWidget, { interactive: true });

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
        "Add an item to your personal packing list. Requires OAuth or a personal pk_user_* API key. Returns a " +
        "single-item card (ChatGPT widget) for the new row — not a full list.",
      inputSchema: {
        name: z.string().min(1).max(120),
        category: z.string().min(1).max(60),
        qty: z.number().int().min(1).optional(),
      },
      _meta: packingItemMeta,
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeWidgetHandler(packingItemMeta, async () => {
          const year = currentBmYear();
          const { id } = await createPersonalItem(account.supabaseUserId, {
            name: input.name,
            category: input.category,
            qty: input.qty ?? 1,
          });
          const slug = `me:${id}`;
          const item = await getResolvedPackingItem({
            supabaseUserId: account.supabaseUserId,
            slug,
            year,
          });
          if (!item) {
            return toPackingItemCard(
              {
                slug,
                name: input.name,
                category: input.category,
                notes: null,
                shelters: [],
                qty: input.qty ?? 1,
                unit: null,
                source: null,
                contested: null,
                sortOrder: 0,
                layer: "personal",
                status: null,
                memberNotes: null,
              },
              year,
            );
          }
          return toPackingItemCard(item, year);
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
        "Set have/need/nope/packed/camp_has on any item in your packing list — the curated base, something your camp " +
        "added, or your own item. `camp_has` means the camp provides it so you do not need to bring it. Use the " +
        "`slug` from playaos_my_packing_list. Returns a single-item card (ChatGPT widget with status buttons). " +
        "For bulk triage: load the list as data, then call this (or playaos_show_packing_item) one slug at a time. " +
        "Requires OAuth or a personal pk_user_* API key.",
      inputSchema: {
        slug: z.string().min(1).max(200),
        status: z.enum(PACKING_ITEM_STATUSES),
        year: z.number().int().optional(),
      },
      _meta: packingItemMeta,
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeWidgetHandler(packingItemMeta, async () => {
          const year = input.year ?? currentBmYear();
          if (!(await setPackingItemStatus(account.supabaseUserId, input.slug, year, input.status))) {
            throw new Error("Packing item not found");
          }
          // Prefer the visible list; fall back to includeHidden so status updates still
          // work on a hidden item — but mark the card hidden so the UI matches reality.
          const visible = await getResolvedPackingItem({
            supabaseUserId: account.supabaseUserId,
            slug: input.slug,
            year,
          });
          const item =
            visible ??
            (await getResolvedPackingItem({
              supabaseUserId: account.supabaseUserId,
              slug: input.slug,
              year,
              includeHidden: true,
            }));
          if (!item) {
            return {
              kind: "packing_item" as const,
              slug: input.slug,
              name: input.slug,
              category: "",
              notes: null,
              status: input.status,
              year,
              layer: "global",
              actions: [...PACKING_ITEM_CARD_ACTIONS],
            };
          }
          return toPackingItemCard({ ...item, status: input.status }, year, { hidden: !visible });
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
        "stops showing up for you. Use the `slug` from playaos_my_packing_list. Returns a single-item card. " +
        "Requires OAuth or a personal pk_user_* API key.",
      inputSchema: {
        slug: z.string().min(1).max(200),
      },
      _meta: packingItemMeta,
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeWidgetHandler(packingItemMeta, async () => {
          const year = currentBmYear();
          const before =
            (await getResolvedPackingItem({
              supabaseUserId: account.supabaseUserId,
              slug: input.slug,
              year,
            })) ??
            (await getResolvedPackingItem({
              supabaseUserId: account.supabaseUserId,
              slug: input.slug,
              year,
              includeHidden: true,
            }));
          await hidePackingItem(account.supabaseUserId, input.slug);
          if (!before) {
            return {
              kind: "packing_item" as const,
              slug: input.slug,
              name: input.slug,
              category: "",
              notes: null,
              status: null,
              year,
              layer: "global",
              hidden: true,
              actions: [] as const,
            };
          }
          return toPackingItemCard(before, year, { hidden: true });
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
        "Undo playaos_hide_packing_item — the item reappears in your resolved packing list. Returns a " +
        "single-item card. Requires OAuth or a personal pk_user_* API key.",
      inputSchema: {
        slug: z.string().min(1).max(200),
      },
      _meta: packingItemMeta,
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeWidgetHandler(packingItemMeta, async () => {
          const year = currentBmYear();
          await unhidePackingItem(account.supabaseUserId, input.slug);
          const item = await getResolvedPackingItem({
            supabaseUserId: account.supabaseUserId,
            slug: input.slug,
            year,
            includeHidden: true,
          });
          if (!item) {
            return {
              kind: "packing_item" as const,
              slug: input.slug,
              name: input.slug,
              category: "",
              notes: null,
              status: null,
              year,
              layer: "global",
              actions: [...PACKING_ITEM_CARD_ACTIONS],
            };
          }
          return toPackingItemCard(item, year);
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

  const containerTypeSchema = z.enum(CONTAINER_TYPES);

  // ─── playaos_create_container ───────────────────────────────────────
  server.registerTool(
    "playaos_create_container",
    {
      title: "Create a packing container",
      annotations: CREATES,
      description:
        "Create a bag/tote/box/suitcase for packing. Optional size and description are freeform labels " +
        "(no capacity enforcement). Requires OAuth or a personal pk_user_* API key.",
      inputSchema: {
        name: z.string().min(1).max(120),
        type: containerTypeSchema.optional(),
        size: z.string().max(80).nullable().optional(),
        description: z.string().max(2000).nullable().optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          const { id } = await createContainer(account.supabaseUserId, {
            name: input.name,
            type: input.type,
            size: input.size,
            notes: input.description,
          });
          return { id };
        }),
      ),
  );

  // ─── playaos_update_container ───────────────────────────────────────
  server.registerTool(
    "playaos_update_container",
    {
      title: "Update a packing container",
      annotations: UPDATES,
      description: "Update name, type, size, or description on one of your packing containers.",
      inputSchema: {
        id: z.string().uuid(),
        name: z.string().min(1).max(120).optional(),
        type: containerTypeSchema.optional(),
        size: z.string().max(80).nullable().optional(),
        description: z.string().max(2000).nullable().optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          const row = await updateContainer(account.supabaseUserId, input.id, {
            name: input.name,
            type: input.type,
            size: input.size,
            notes: input.description,
          });
          if (!row) throw new Error("Container not found");
          return {
            id: row.id,
            name: row.name,
            type: row.type,
            size: row.size,
            description: row.notes,
          };
        }),
      ),
  );

  // ─── playaos_delete_container ───────────────────────────────────────
  server.registerTool(
    "playaos_delete_container",
    {
      title: "Delete a packing container",
      annotations: UPDATES,
      description:
        "Delete a container. Items that were in it are unpacked (placement cleared) and their status is set to have.",
      inputSchema: {
        id: z.string().uuid(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeHandler(async () => {
          const ok = await deleteContainer(account.supabaseUserId, input.id);
          if (!ok) throw new Error("Container not found");
          return { ok: true };
        }),
      ),
  );

  // ─── playaos_pack_item ──────────────────────────────────────────────
  server.registerTool(
    "playaos_pack_item",
    {
      title: "Pack an item into a container",
      annotations: UPDATES,
      description:
        "Place a packing-list item (by `slug` from playaos_my_packing_list) into a container, or move it between " +
        "containers. Sets status to packed. Requires OAuth or a personal pk_user_* API key.",
      inputSchema: {
        slug: z.string().min(1).max(200),
        containerId: z.string().uuid(),
        year: z.number().int().optional(),
      },
      _meta: packingItemMeta,
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeWidgetHandler(packingItemMeta, async () => {
          const year = input.year ?? currentBmYear();
          const placed = await placePackingItem(account.supabaseUserId, {
            slug: input.slug,
            containerId: input.containerId,
            year,
          });
          if (!placed) throw new Error("Packing item not found");
          const item = await getResolvedPackingItem({
            supabaseUserId: account.supabaseUserId,
            slug: input.slug,
            year,
            includeHidden: true,
          });
          if (!item) {
            return {
              kind: "packing_item" as const,
              slug: input.slug,
              name: input.slug,
              category: "other",
              notes: null,
              status: "packed",
              year,
              layer: "global",
              containerId: input.containerId,
              actions: [...PACKING_ITEM_CARD_ACTIONS],
            };
          }
          return toPackingItemCard(item, year);
        }),
      ),
  );

  // ─── playaos_unpack_item ────────────────────────────────────────────
  server.registerTool(
    "playaos_unpack_item",
    {
      title: "Unpack an item from its container",
      annotations: UPDATES,
      description:
        "Remove a packing-list item from its container. Sets status to have. Requires OAuth or a personal " +
        "pk_user_* API key.",
      inputSchema: {
        slug: z.string().min(1).max(200),
        year: z.number().int().optional(),
      },
      _meta: packingItemMeta,
    },
    (input, extra) =>
      withAccountWrite(extra, (account) =>
        safeWidgetHandler(packingItemMeta, async () => {
          const year = input.year ?? currentBmYear();
          const unpacked = await unpackPackingItem(account.supabaseUserId, { slug: input.slug, year });
          if (!unpacked) throw new Error(`No placement found for ${input.slug}`);
          const item = await getResolvedPackingItem({
            supabaseUserId: account.supabaseUserId,
            slug: input.slug,
            year,
            includeHidden: true,
          });
          if (!item) {
            return {
              kind: "packing_item" as const,
              slug: input.slug,
              name: input.slug,
              category: "other",
              notes: null,
              status: "have",
              year,
              layer: "global",
              actions: [...PACKING_ITEM_CARD_ACTIONS],
            };
          }
          return toPackingItemCard(item, year);
        }),
      ),
  );
}
