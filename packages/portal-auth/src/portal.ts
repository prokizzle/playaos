import { headers } from "next/headers";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth";
import { buildOrgAbility, isPlainFeaturesObject } from "@playa-os/casl";
import { isAccountDeletionPending } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { orgAbilities, profiles } from "@playa-os/db/schema";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { resolveOrgFromHost } from "./org-context";
import { withTransientDbRetry } from "./transient-db-retry";

interface SupabaseHeaderContext {
  supabaseUserId: string;
  /** The token's OAuth `client_id` claim, when it had one (`null` = bare session token). */
  clientId: string | null;
  /** The token's org claim, when present (middleware forwards it opportunistically). */
  claimedOrgId: string | null;
}

/**
 * Confused-deputy guard (ADR-058, PLA-964). A token minted for an OAuth *client* (it carries a
 * `client_id` claim) must be org-scoped to THIS host's org. That rejects org-less clients — a
 * DCR-registered or `mcp_personal` connector token has no org claims — and cross-org tokens
 * (camp A's token replayed at camp B's host). A bare session token (no `client_id`, the user's own
 * login) is unaffected: the org stays host-resolved (PLA-647).
 *
 * Fail closed: a present-but-empty `client_id` is a malformed OAuth token, not a session token.
 *
 * Shared by BOTH acceptance paths — the middleware-forwarded headers and the raw bearer token —
 * so they cannot drift. Applying it on only one of them is exactly the hole PLA-964 left open.
 */
function assertOAuthClientTokenScopedToOrg(clientId: string | null, claimedOrgId: string | null, orgId: string): void {
  if (clientId === null) return; // bare session token
  if (clientId.length === 0 || claimedOrgId === null || claimedOrgId !== orgId) {
    throw new AuthError("Supabase token is not authorized for this camp");
  }
}

/**
 * Portal auth: resolves org from hostname, finds profile by verified Supabase
 * org/profile claims forwarded by middleware or verified from a bearer token.
 */
export async function requirePortalAuth() {
  const headersList = await headers();
  const host = headersList.get("x-org-host");
  if (!host) throw new AuthError("No organization context");

  const org = await resolveOrgFromHost(host);
  if (!org) throw new AuthError("Organization not found");

  const forwardedSupabaseContext = await readForwardedSupabaseContext(headersList);
  if (forwardedSupabaseContext) {
    // Re-apply the ADR-058 guard here because this
    // branch short-circuits before the bearer branch below (PLA-964).
    assertOAuthClientTokenScopedToOrg(forwardedSupabaseContext.clientId, forwardedSupabaseContext.claimedOrgId, org.id);
    return buildSupabasePortalContext(org, forwardedSupabaseContext);
  }

  const token = extractBearerToken(headersList.get("authorization"));
  if (token && looksLikeSupabaseJwt(token)) {
    const supabaseResult = await verifySupabaseJwt(token);
    if (!supabaseResult.ok) throw new AuthError("Invalid Supabase token");

    const clientId =
      typeof supabaseResult.claims.client_id === "string" ? supabaseResult.claims.client_id.trim() : null;
    // Only resolve org claims for OAuth-client tokens — a bare session token carries none and
    // takes the host-resolved org (PLA-647).
    let claimedOrgId: string | null = null;
    if (clientId !== null) {
      const orgContext = supabaseClaimsToOrgContext(supabaseResult.claims);
      claimedOrgId = orgContext.ok ? orgContext.context.orgId : null;
    }
    assertOAuthClientTokenScopedToOrg(clientId, claimedOrgId, org.id);

    return buildSupabasePortalContext(org, {
      supabaseUserId: supabaseResult.claims.sub,
      clientId,
      claimedOrgId,
    });
  }

  throw new AuthError();
}

async function readForwardedSupabaseContext(headersList: Pick<Headers, "get">): Promise<SupabaseHeaderContext | null> {
  if (headersList.get("x-playaos-auth-provider") !== "supabase") return null;

  // Only the verified Supabase user id is required — the org is resolved from the
  // host and the profile from (orgId, supabaseUserId). Org/profile headers, when
  // present, are just a claims fast-path the middleware forwards opportunistically.
  const supabaseUserId = headersList.get("x-playaos-supabase-user-id");
  if (!supabaseUserId) throw new AuthError("Invalid Supabase auth context");

  // Never trust these headers on their own (PORTAL-01). The middleware matcher can be bypassed on
  // dotted paths (e.g. /admin/members/x.png), so a client could forge them. The middleware also
  // forwards the verified access token; re-verify it here and require its subject to match.
  const token = headersList.get("x-playaos-supabase-token");
  if (!token) throw new AuthError("Invalid Supabase auth context");
  const verified = await verifySupabaseJwt(token);
  if (!verified.ok || verified.claims.sub !== supabaseUserId) throw new AuthError("Invalid Supabase auth context");

  // `x-playaos-supabase-client-id` is set by the middleware whenever the verified token carried a
  // `client_id` claim (empty string included, so a malformed OAuth token still fails closed).
  // Absent header = bare session token.
  const headerClientId = headersList.get("x-playaos-supabase-client-id");
  const headerOrgId = headersList.get("x-playaos-org-id");

  // The verified token is authoritative: an OAuth-client token cannot shed its `client_id` (and
  // thereby the ADR-058 guard) by omitting the forwarded client-id header.
  const tokenClientId = typeof verified.claims.client_id === "string" ? verified.claims.client_id.trim() : null;
  if (tokenClientId !== null) {
    const orgContext = supabaseClaimsToOrgContext(verified.claims);
    return { supabaseUserId, clientId: tokenClientId, claimedOrgId: orgContext.ok ? orgContext.context.orgId : null };
  }

  return { supabaseUserId, clientId: headerClientId, claimedOrgId: headerOrgId };
}

async function buildSupabasePortalContext(
  org: NonNullable<Awaited<ReturnType<typeof resolveOrgFromHost>>>,
  context: SupabaseHeaderContext,
) {
  if (await withTransientDbRetry(() => isAccountDeletionPending(context.supabaseUserId))) {
    throw new AuthError("Account deletion is pending or completed");
  }
  // The org is authoritative from the host; the profile is the unique
  // (orgId, supabaseUserId) row (profiles_supabase_user_id_org_id_key). The
  // session does not need to carry an org_id claim — this is what fixes the
  // direct-login redirect loop (PLA-647). A signed-in user with no profile in
  // this camp resolves to null → AuthError (handled), not a loop.
  const profile = await withTransientDbRetry(() =>
    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.orgId, org.id), eq(profiles.supabaseUserId, context.supabaseUserId)),
    }),
  );
  if (!profile) throw AuthError.profileNotFound();
  if (profile.status === "inactive" || profile.status === "rejected") {
    throw new AuthError("This membership is no longer active");
  }

  const ability = await buildAbilityForProfile(org.id, profile.role ?? "member");

  return {
    orgId: org.id,
    orgSlug: org.slug,
    profileId: profile.id,
    userId: profile.id,
    supabaseUserId: context.supabaseUserId,
    role: profile.role,
    email: profile.email,
    ability,
    features: isPlainFeaturesObject(org.features) ? org.features : null,
  };
}

async function buildAbilityForProfile(orgId: string, role: string) {
  const rules = await withTransientDbRetry(() =>
    dbAdmin.query.orgAbilities.findMany({
      where: and(eq(orgAbilities.orgId, orgId), eq(orgAbilities.role, role)),
    }),
  );

  return buildOrgAbility(
    role,
    rules.map((r) => ({
      action: r.action,
      subject: r.subject,
      conditions: r.conditions as Record<string, unknown> | null | undefined,
      inverted: r.inverted ?? undefined,
    })),
  );
}
