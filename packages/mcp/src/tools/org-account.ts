/**
 * Shared org guard for the authenticated camp-admin MCP tools (Slice 2, ADR-057).
 *
 * Slice 2 reuses the org-less client-presence token (ADR-058) — the token names
 * a user (`sub`), not an org. Since the transport is stateless, each camp-admin
 * tool takes an explicit `orgSlug` argument and funnels through
 * `withOrgAccount`, which — in one place, so it can't be forgotten — resolves
 * the account, confirms the caller has a profile in that camp, and hands the
 * tool the resolved `{ orgId, role, … }`.
 *
 * The membership lookup IS the org-authorization gate: a token can only act on
 * camps the caller belongs to (org is never trusted from the token), and because
 * it's a per-call lookup, a removed/downgraded profile fails immediately — the
 * admin tools are revocation-safe (ADR-057 Q7).
 */

import { listUserCamps } from "@playa-os/db";

import { sanitizeError } from "../tool-helpers.js";
import { type ToolResult, toolError } from "../tool-results.js";
import { type ToolExtra, withAccount } from "./account-auth.js";

const REQUIRES_ORG_SLUG = "Pass the camp's `orgSlug` — call `playaos_my_camps` to see the camps you belong to.";
const NOT_A_MEMBER = "You don't have a profile in that camp. Call `playaos_my_camps` to see the camps you belong to.";

/** The caller resolved against a specific camp they belong to. */
export interface OrgAccount {
  supabaseUserId: string;
  orgId: string;
  orgSlug: string;
  /** The caller's role in this camp (drives CASL in the tool). */
  role: string | null;
}

/**
 * Run `handler` with the caller resolved against `orgSlug`, only if the request
 * is authenticated AND the caller has a profile in that camp. Fails closed
 * otherwise (never touches `handler`), so a new camp-admin tool can't skip the
 * org-membership gate.
 */
export async function withOrgAccount(
  extra: ToolExtra,
  orgSlug: string,
  handler: (account: OrgAccount) => Promise<ToolResult>,
): Promise<ToolResult> {
  return withAccount(extra, async (account) => {
    const slug = orgSlug.trim();
    if (slug.length === 0) return toolError(REQUIRES_ORG_SLUG);

    let camps: Awaited<ReturnType<typeof listUserCamps>>["camps"];
    try {
      ({ camps } = await listUserCamps(account.supabaseUserId));
    } catch (err) {
      // A transient DB error must surface as a sanitized tool error, not a
      // thrown 500 that could leak internals through the transport.
      return toolError(sanitizeError(err));
    }
    const camp = camps.find((c) => c.slug === slug);
    if (!camp) return toolError(NOT_A_MEMBER);

    return handler({
      supabaseUserId: account.supabaseUserId,
      orgId: camp.orgId,
      orgSlug: camp.slug,
      role: camp.role,
    });
  });
}
