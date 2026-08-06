/**
 * Authenticated camp-admin MCP tools (Slice 2, ADR-057 / PLA-963). These act AS
 * a signed-in user across the camps they belong to. Org selection is a per-call
 * `orgSlug` argument (see `withOrgAccount`); `playaos_my_camps` is the discovery
 * tool that tells the agent which slugs it can pass.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import { listUserCamps } from "@playa-os/db";

import { safeHandler } from "../tool-helpers.js";
import { withAccount } from "./account-auth.js";
import { READS } from "./annotations.js";
import { requiredAccountToolMeta } from "./security.js";

export function registerCampAdminTools(server: McpServer): void {
  // ─── playaos_my_camps ─────────────────────────────────────────────
  server.registerTool(
    "playaos_my_camps",
    {
      title: "List your camps",
      annotations: READS,
      description:
        "List the PlayaOS camps you have a profile in, with your role in each. Requires your account (a pk_user_* API key or an OAuth connector). Pass a camp's `slug` as the `orgSlug` argument to the camp-admin tools, which then authorize by your role in that camp.",
      inputSchema: {},
      _meta: requiredAccountToolMeta(),
    },
    (_input, extra) =>
      withAccount(extra, (account) =>
        safeHandler(async () => {
          const { camps } = await listUserCamps(account.supabaseUserId);
          return { camps: camps.map((c) => ({ slug: c.slug, name: c.name, role: c.role })) };
        }),
      ),
  );
}
