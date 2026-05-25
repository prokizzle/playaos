import { headers } from "next/headers";

import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNull } from "drizzle-orm";

import { buildOrgAbility } from "@/lib/casl/build-ability";
import { isPlainFeaturesObject } from "@/lib/casl/features";
import { db } from "@/lib/drizzle";
import { orgAbilities, profiles } from "@/lib/drizzle/schema/schema";
import { resolveOrgFromHost } from "@/lib/org-context";
import { createServerSupabaseClient } from "@/lib/supabase-server";

/**
 * Portal auth: resolves org from hostname, finds profile by supabaseUserId + orgId.
 * Does NOT require Clerk org membership — only requires a Supabase user session.
 * Falls back to email matching for the invite path (profile with null supabaseUserId).
 * Auto-creates an applicant profile for brand-new SSO users with no pre-existing record.
 */
export async function requirePortalAuth() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) throw new AuthError();

  // Resolve org from hostname
  const headersList = await headers();
  const host = headersList.get("x-org-host");
  if (!host) throw new AuthError("No organization context");

  const org = await resolveOrgFromHost(host);
  if (!org) throw new AuthError("Organization not found");

  // Try to find profile by supabaseUserId + orgId
  let profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.supabaseUserId, user.id), eq(profiles.orgId, org.id)),
  });

  // Invite path: no profile by supabaseUserId, try email match
  if (!profile) {
    profile = await db.transaction(async (tx) => {
      let txProfile = null;
      const email = user.email;

      if (email) {
        const candidate = await tx.query.profiles.findFirst({
          where: and(eq(profiles.email, email), eq(profiles.orgId, org.id), isNull(profiles.supabaseUserId)),
        });
        if (candidate) {
          txProfile = candidate;
        }
      }

      // Backfill supabaseUserId on the matched profile
      if (txProfile && !txProfile.supabaseUserId) {
        const [linkedProfile] = await tx
          .update(profiles)
          .set({ supabaseUserId: user.id })
          .where(and(eq(profiles.id, txProfile.id), isNull(profiles.supabaseUserId)))
          .returning();
        if (!linkedProfile) {
          const winningProfile = await tx.query.profiles.findFirst({
            where: and(eq(profiles.supabaseUserId, user.id), eq(profiles.orgId, org.id)),
          });
          if (!winningProfile) throw new AuthError("Profile link failed");
          return winningProfile;
        }
        return linkedProfile;
      }

      // SSO new-user path: no pre-existing profile — auto-create an applicant record
      if (!txProfile) {
        if (!email) throw new AuthError("No email address on Supabase user");

        const newProfileId = crypto.randomUUID();
        const referralCode = crypto.randomUUID().slice(0, 8).toUpperCase();
        const metadata = user.user_metadata;

        try {
          await tx.insert(profiles).values({
            id: newProfileId,
            supabaseUserId: user.id,
            email,
            firstName: typeof metadata?.first_name === "string" ? metadata.first_name : "",
            lastName: typeof metadata?.last_name === "string" ? metadata.last_name : "",
            referralCode,
            orgId: org.id,
            role: "applicant",
            status: "applicant",
          });

          logInfo("Auto-created applicant profile for SSO user", {
            action: "portal.auth",
            extra: { profileId: newProfileId, orgId: org.id },
          });

          txProfile = await tx.query.profiles.findFirst({
            where: eq(profiles.id, newProfileId),
          });
        } catch (err) {
          if (err instanceof Error && err.message.includes("duplicate key")) {
            // Race condition: another request (or webhook) already created the profile.
            // Re-read by supabaseUserId + orgId to get the winning insert.
            txProfile = await tx.query.profiles.findFirst({
              where: and(eq(profiles.supabaseUserId, user.id), eq(profiles.orgId, org.id)),
            });
            if (!txProfile) throw new AuthError("Profile creation failed");
          } else {
            throw err;
          }
        }
      }

      return txProfile;
    });
  }

  if (!profile) throw new AuthError("Profile not found");

  // Load CASL abilities
  const rules = await db.query.orgAbilities.findMany({
    where: and(eq(orgAbilities.orgId, org.id), eq(orgAbilities.role, profile.role ?? "member")),
  });

  const ability = buildOrgAbility(
    profile.role ?? "member",
    rules.map((r) => ({
      action: r.action,
      subject: r.subject,
      conditions: r.conditions as Record<string, unknown> | null | undefined,
      inverted: r.inverted ?? undefined,
    })),
  );

  return {
    orgId: org.id,
    profileId: profile.id,
    userId: profile.id,
    clerkUserId: "", // No longer used during transition
    supabaseUserId: user.id,
    clerkOrgId: "", // No longer needed for portal auth
    role: profile.role,
    email: profile.email,
    ability,
    // organizations.features jsonb — normalized here so every caller gets
    // a guaranteed shape (`Record<string, unknown> | null`) and doesn't
    // have to re-validate. A stray non-object scalar (string, number,
    // array) would otherwise crash `flag in features` in any consumer.
    // Distinct from `ability` (built from org_abilities role rules);
    // this is the OrgFeature flag map per PLA-238.
    features: isPlainFeaturesObject(org.features) ? org.features : null,
  };
}
