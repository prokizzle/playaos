/**
 * Authenticated public MCP tools (M6.8). Unlike the anonymous `public.ts` tools,
 * these act AS a gift-layer account and require a personal `pk_user_*` key. The
 * key is verified per-request by the transport host (`withMcpAuth` in
 * services/api/app/mcp/route.ts), which puts the resolved account on
 * `extra.authInfo.extra.supabaseUserId`. A request without a valid key still
 * reaches these tools (the public server also serves anonymous read tools) but
 * gets a clear "requires a key" error instead of acting unauthenticated.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createListing, createPersonalItem, voteOnCatalogItem } from "@playa-os/db";
import { z } from "zod";

import { safeHandler } from "../tool-helpers.js";
import { toolError } from "../tool-results.js";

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

const REQUIRES_KEY =
  "This tool acts on your account and requires a personal API key. Send it as `Authorization: Bearer pk_user_...` (create one at https://playaos.app/dashboard/developer).";
const REQUIRES_EMAIL = "This tool requires your account to have an email address before creating a listing.";
const REPLY_EMAIL_MISMATCH = "replyEmail must match the email address on your account.";

interface ResolvedAccount {
  supabaseUserId: string;
  email: string | null;
}

/** The signed-in account, if the request carried a valid pk_user_* key. */
function resolveAccount(extra: { authInfo?: { extra?: Record<string, unknown> } }): ResolvedAccount | null {
  const id = extra.authInfo?.extra?.supabaseUserId;
  if (typeof id !== "string") return null;
  const email = extra.authInfo?.extra?.email;
  return { supabaseUserId: id, email: typeof email === "string" ? email : null };
}

function emailsMatch(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function registerPublicWriteTools(server: McpServer): void {
  // ─── playaos_create_listing ───────────────────────────────────────
  server.registerTool(
    "playaos_create_listing",
    {
      title: "Post a marketplace listing",
      description:
        "Create a public marketplace listing as your account. Requires a personal pk_user_* API key. Returns the new listing id.",
      inputSchema: {
        category: z.enum(LISTING_CATEGORIES),
        title: z.string().min(1).max(100),
        body: z.string().min(1).max(5000),
        replyEmail: z.string().email().describe("Where interested people reply to you"),
        price: z.number().int().nonnegative().optional().describe("Price in whole dollars"),
        location: z.string().max(200).optional(),
        subcategory: z.string().max(100).optional(),
      },
    },
    async (input, extra) => {
      const account = resolveAccount(extra);
      if (!account) return toolError(REQUIRES_KEY);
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
    },
  );

  // ─── playaos_vote_packing_item ────────────────────────────────────
  server.registerTool(
    "playaos_vote_packing_item",
    {
      title: "Vote on a packing catalog item",
      description:
        "Up- or down-vote a crowdsourced packing catalog item (value 1 or -1). Your vote is changeable, not stackable. Requires a personal pk_user_* API key.",
      inputSchema: {
        catalogItemId: z.string().uuid(),
        value: z.union([z.literal(1), z.literal(-1)]),
      },
    },
    async (input, extra) => {
      const supabaseUserId = resolveAccount(extra)?.supabaseUserId;
      if (!supabaseUserId) return toolError(REQUIRES_KEY);
      return safeHandler(async () => {
        await voteOnCatalogItem(supabaseUserId, input.catalogItemId, input.value);
        return { ok: true };
      });
    },
  );

  // ─── playaos_add_packing_item ─────────────────────────────────────
  server.registerTool(
    "playaos_add_packing_item",
    {
      title: "Add an item to your packing list",
      description:
        "Add an item to your personal packing list. Requires a personal pk_user_* API key. Returns the new item id.",
      inputSchema: {
        name: z.string().min(1).max(120),
        category: z.string().min(1).max(60),
        qty: z.number().int().min(1).optional(),
      },
    },
    async (input, extra) => {
      const supabaseUserId = resolveAccount(extra)?.supabaseUserId;
      if (!supabaseUserId) return toolError(REQUIRES_KEY);
      return safeHandler(async () => {
        const { id } = await createPersonalItem(supabaseUserId, {
          name: input.name,
          category: input.category,
          qty: input.qty ?? 1,
        });
        return { itemId: id };
      });
    },
  );
}
