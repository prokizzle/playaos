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
import { dbAdmin, listUserCamps, orgAbilities, profiles } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

import { sanitizeError } from "../tool-helpers.js";
import { type ToolResult, toolError } from "../tool-results.js";
import { type ResolvedAccount, requireWriteScope, type ToolExtra, withAccount } from "./account-auth.js";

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

/** An {@link OrgAccount} plus the caller's profile id in the camp — the actor for audited writes. */
export interface OrgAccountWrite extends OrgAccount {
  /** The caller's `profiles.id` in this camp, passed as `actorProfileId` to domain writes. */
  profileId: string;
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
 * Resolve a signed-in account against `orgSlug`: trim/validate the slug, confirm
 * the caller has a profile in that camp (the membership lookup IS the org gate),
 * and build the camp CASL ability. Returns the `OrgAccount` on success or a
 * `toolError` on any failure. Shared by both the read guard (`withOrgAccount`)
 * and the write guard (`withOrgAccountWrite`) so the membership + ability logic
 * lives in exactly one place.
 */
async function resolveOrgAccount(account: ResolvedAccount, orgSlug: string): Promise<OrgAccount | ToolResult> {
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

  return {
    supabaseUserId: account.supabaseUserId,
    orgId: camp.orgId,
    orgSlug: camp.slug,
    role: camp.role,
    ability,
  };
}

/** Look up the caller's `profiles.id` in the camp — the actor for audited writes. */
async function resolveActorProfileId(orgId: string, supabaseUserId: string): Promise<string | null> {
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.supabaseUserId, supabaseUserId)),
    columns: { id: true },
  });
  return profile?.id ?? null;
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
    const resolved = await resolveOrgAccount(account, orgSlug);
    if ("content" in resolved) return resolved; // ToolResult error (OrgAccount has no `content`)
    return handler(resolved);
  });
}

/**
 * The write counterpart of {@link withOrgAccount}: additionally requires the
 * write scope and resolves the caller's actor `profileId`. It does NOT consume a
 * per-account write slot — billing is deferred to the tool (via
 * `consumeAccountWriteSlot`) so a preview/confirmation step doesn't burn budget.
 * Fails closed on missing account, missing write scope, non-membership, or a
 * missing profile row.
 */
export async function withOrgAccountWrite(
  extra: ToolExtra,
  orgSlug: string,
  handler: (account: OrgAccountWrite) => Promise<ToolResult>,
): Promise<ToolResult> {
  const scoped = requireWriteScope(extra);
  if ("content" in scoped) return scoped; // ToolResult error (ResolvedAccount has no `content`)

  const resolved = await resolveOrgAccount(scoped, orgSlug);
  if ("content" in resolved) return resolved;

  let profileId: string | null;
  try {
    profileId = await resolveActorProfileId(resolved.orgId, resolved.supabaseUserId);
  } catch (err) {
    return toolError(sanitizeError(err));
  }
  if (!profileId) return toolError(NOT_A_MEMBER);

  return handler({ ...resolved, profileId });
}
