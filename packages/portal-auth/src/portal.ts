import { headers } from "next/headers";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth";
import { buildOrgAbility, isPlainFeaturesObject } from "@playa-os/casl";
import { dbAdmin } from "@playa-os/db/client";
import { orgAbilities, profiles } from "@playa-os/db/schema";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { resolveOrgFromHost } from "./org-context";
import { withTransientDbRetry } from "./transient-db-retry";

interface SupabaseHeaderContext {
  supabaseUserId: string;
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

  const forwardedSupabaseContext = readForwardedSupabaseContext(headersList);
  if (forwardedSupabaseContext) {
    return buildSupabasePortalContext(org, forwardedSupabaseContext);
  }

  const token = extractBearerToken(headersList.get("authorization"));
  if (token && looksLikeSupabaseJwt(token)) {
    const supabaseResult = await verifySupabaseJwt(token);
    if (!supabaseResult.ok) throw new AuthError("Invalid Supabase token");

    // Confused-deputy guard (ADR-058): a token minted for an OAuth *client*
    // (carries a `client_id` claim) must be org-scoped to THIS host's org. This
    // rejects org-less clients — a DCR-registered or `mcp_personal` connector
    // token has no org claims — and cross-org tokens (camp A's token replayed
    // at camp B's host). A bare session token (no `client_id` claim, the user's
    // own login) is unaffected: the org stays host-resolved (PLA-647).
    //
    // Fail closed: a present-but-empty `client_id` is a malformed OAuth token,
    // not a session token — treat it as an OAuth token that fails the org gate.
    const clientId =
      typeof supabaseResult.claims.client_id === "string" ? supabaseResult.claims.client_id.trim() : null;
    if (clientId !== null) {
      const orgContext = supabaseClaimsToOrgContext(supabaseResult.claims);
      if (clientId.length === 0 || !orgContext.ok || orgContext.context.orgId !== org.id) {
        throw new AuthError("Supabase token is not authorized for this camp");
      }
    }

    return buildSupabasePortalContext(org, { supabaseUserId: supabaseResult.claims.sub });
  }

  throw new AuthError();
}

function readForwardedSupabaseContext(headersList: Pick<Headers, "get">): SupabaseHeaderContext | null {
  if (headersList.get("x-playaos-auth-provider") !== "supabase") return null;

  // Only the verified Supabase user id is required — the org is resolved from the
  // host and the profile from (orgId, supabaseUserId). Org/profile headers, when
  // present, are just a claims fast-path the middleware forwards opportunistically.
  const supabaseUserId = headersList.get("x-playaos-supabase-user-id");
  if (!supabaseUserId) throw new AuthError("Invalid Supabase auth context");

  return { supabaseUserId };
}

async function buildSupabasePortalContext(
  org: NonNullable<Awaited<ReturnType<typeof resolveOrgFromHost>>>,
  context: SupabaseHeaderContext,
) {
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
