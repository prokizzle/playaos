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
import { listListingsByOwner, listPersonalItems } from "@playa-os/db";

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
  server.registerTool(
    "playaos_my_packing_list",
    {
      title: "List your packing items",
      annotations: READS,
      description:
        "List the items on your personal packing list. Requires your personal account (a pk_user_* API key or an OAuth connector).",
      inputSchema: {},
      _meta: requiredAccountToolMeta(),
    },
    (_input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const items = await listPersonalItems(account.supabaseUserId);
          return { items };
        }),
      ),
  );
}
