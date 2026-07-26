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

import { type AppAbility, buildOrgAbility } from "@playa-os/casl";
import { dbAdmin, listUserCamps, orgAbilities } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

import { sanitizeError } from "../tool-helpers.js";
import { type ToolResult, toolError } from "../tool-results.js";
import { type ToolExtra, withAccount } from "./account-auth.js";

const REQUIRES_ORG_SLUG = "Pass the camp's `orgSlug` — call `playaos_my_camps` to see the camps you belong to.";
const NOT_A_MEMBER = "You don't have a profile in that camp. Call `playaos_my_camps` to see the camps you belong to.";

/** A camp profile with no explicit role is treated as a plain member (mirrors portal-auth). */
const DEFAULT_ROLE = "member";

/** The caller resolved against a specific camp they belong to. */
export interface OrgAccount {
  supabaseUserId: string;
  orgId: string;
  orgSlug: string;
  /** The caller's role in this camp. */
  role: string | null;
  /**
   * CASL ability built from the camp's `org_abilities` rows for the caller's
   * role — the per-call authorization gate. Tools check `ability.can(action,
   * subject)` before touching data, mirroring the `requireOrgContext()` path
   * (ADR-057 Q4). Because it's rebuilt every call, a removed/downgraded profile
   * loses access immediately (revocation-safe, ADR-057 Q7).
   */
  ability: AppAbility;
}

/**
 * Build the caller's CASL ability for a camp from the stored `org_abilities`
 * rows for their role — the same inputs `buildAbilityForProfile` uses in
 * portal-auth. `dbAdmin` is required because the caller has no RLS context here
 * (the token names a user, not an org); tenant isolation is the explicit
 * `orgId`/`role` filter.
 */
async function buildCampAbility(orgId: string, role: string | null): Promise<AppAbility> {
  const effectiveRole = role ?? DEFAULT_ROLE;
  const rules = await dbAdmin.query.orgAbilities.findMany({
    where: and(eq(orgAbilities.orgId, orgId), eq(orgAbilities.role, effectiveRole)),
  });
  return buildOrgAbility(
    effectiveRole,
    rules.map((r) => ({
      action: r.action,
      subject: r.subject,
      conditions: r.conditions as Record<string, unknown> | null | undefined,
      inverted: r.inverted ?? undefined,
    })),
  );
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

    let ability: AppAbility;
    try {
      ability = await buildCampAbility(camp.orgId, camp.role);
    } catch (err) {
      return toolError(sanitizeError(err));
    }

    return handler({
      supabaseUserId: account.supabaseUserId,
      orgId: camp.orgId,
      orgSlug: camp.slug,
      role: camp.role,
      ability,
    });
  });
}
