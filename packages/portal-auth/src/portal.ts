import { headers } from "next/headers";

import {
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "@playa-os/auth";
import { buildOrgAbility, isPlainFeaturesObject } from "@playa-os/casl";
import { db } from "@playa-os/db/client";
import { orgAbilities, profiles } from "@playa-os/db/schema";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { resolveOrgFromHost } from "./org-context";

interface SupabaseHeaderContext {
  orgId: string;
  profileId: string;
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

    const orgContext = supabaseClaimsToOrgContext(supabaseResult.claims);
    if (!orgContext.ok || orgContext.context.orgId !== org.id) {
      throw new AuthError("Invalid organization context");
    }

    return buildSupabasePortalContext(org, orgContext.context);
  }

  throw new AuthError();
}

function readForwardedSupabaseContext(headersList: Pick<Headers, "get">): SupabaseHeaderContext | null {
  if (headersList.get("x-playaos-auth-provider") !== "supabase") return null;

  const orgId = headersList.get("x-playaos-org-id");
  const profileId = headersList.get("x-playaos-profile-id");
  const supabaseUserId = headersList.get("x-playaos-supabase-user-id");
  if (!orgId || !profileId || !supabaseUserId) throw new AuthError("Invalid Supabase auth context");

  return { orgId, profileId, supabaseUserId };
}

async function buildSupabasePortalContext(
  org: NonNullable<Awaited<ReturnType<typeof resolveOrgFromHost>>>,
  context: SupabaseHeaderContext,
) {
  if (context.orgId !== org.id) throw new AuthError("Invalid organization context");

  const profile = await db.query.profiles.findFirst({
    where: and(
      eq(profiles.id, context.profileId),
      eq(profiles.orgId, org.id),
      eq(profiles.supabaseUserId, context.supabaseUserId),
    ),
  });
  if (!profile) throw new AuthError("Profile not found");

  const ability = await buildAbilityForProfile(org.id, profile.role ?? "member");

  return {
    orgId: org.id,
    profileId: profile.id,
    userId: profile.id,
    clerkUserId: profile.clerkUserId ?? "",
    supabaseUserId: context.supabaseUserId,
    clerkOrgId: "",
    role: profile.role,
    email: profile.email,
    ability,
    features: isPlainFeaturesObject(org.features) ? org.features : null,
  };
}

async function buildAbilityForProfile(orgId: string, role: string) {
  const rules = await db.query.orgAbilities.findMany({
    where: and(eq(orgAbilities.orgId, orgId), eq(orgAbilities.role, role)),
  });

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
