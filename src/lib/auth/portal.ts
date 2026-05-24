import { headers } from "next/headers";

import { auth, currentUser } from "@clerk/nextjs/server";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { buildOrgAbility } from "@/lib/casl/build-ability";
import { isPlainFeaturesObject } from "@/lib/casl/features";
import { db } from "@/lib/drizzle";
import { orgAbilities, profiles } from "@/lib/drizzle/schema/schema";
import { resolveOrgFromHost } from "@/lib/org-context";

/**
 * Portal auth: resolves org from hostname, finds profile by clerkUserId + orgId.
 * Does NOT require Clerk org membership — only requires a Clerk user session.
 * Falls back to email matching for the invite path (profile with null clerkUserId).
 * Auto-creates an applicant profile for brand-new SSO users with no pre-existing record.
 */
export async function requirePortalAuth() {
  const { userId } = await auth();
  if (!userId) throw new AuthError();

  // Resolve org from hostname
  const headersList = await headers();
  const host = headersList.get("x-org-host");
  if (!host) throw new AuthError("No organization context");

  const org = await resolveOrgFromHost(host);
  if (!org) throw new AuthError("Organization not found");

  // Try to find profile by clerkUserId + orgId
  let profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.clerkUserId, userId), eq(profiles.orgId, org.id)),
  });

  // Invite path: no profile by clerkUserId, try email match across all Clerk email addresses
  if (!profile) {
    const clerkUser = await currentUser();
    const emails = clerkUser?.emailAddresses?.map((e) => e.emailAddress).filter(Boolean) ?? [];

    for (const email of emails) {
      const candidate = await db.query.profiles.findFirst({
        where: and(eq(profiles.email, email), eq(profiles.orgId, org.id)),
      });
      if (candidate) {
        profile = candidate;
        break;
      }
    }

    // Backfill clerkUserId on the matched profile
    if (profile && !profile.clerkUserId) {
      await db.update(profiles).set({ clerkUserId: userId }).where(eq(profiles.id, profile.id));
      profile = { ...profile, clerkUserId: userId };
    }

    // SSO new-user path: no pre-existing profile — auto-create an applicant record
    if (!profile && clerkUser) {
      const email = clerkUser.primaryEmailAddress?.emailAddress;
      if (!email) throw new AuthError("No email address on Clerk user");

      const newProfileId = crypto.randomUUID();
      const referralCode = crypto.randomUUID().slice(0, 8).toUpperCase();

      try {
        await db.insert(profiles).values({
          id: newProfileId,
          clerkUserId: userId,
          email,
          firstName: clerkUser.firstName ?? "",
          lastName: clerkUser.lastName ?? "",
          referralCode,
          orgId: org.id,
          role: "applicant",
          status: "applicant",
        });

        logInfo("Auto-created applicant profile for SSO user", {
          action: "portal.auth",
          extra: { profileId: newProfileId, orgId: org.id },
        });

        profile = await db.query.profiles.findFirst({
          where: eq(profiles.id, newProfileId),
        });
      } catch {
        // Race condition: another request (or webhook) already created the profile.
        // Re-read by clerkUserId + orgId to get the winning insert.
        profile = await db.query.profiles.findFirst({
          where: and(eq(profiles.clerkUserId, userId), eq(profiles.orgId, org.id)),
        });
        if (!profile) throw new AuthError("Profile creation failed");
      }
    }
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
    clerkUserId: userId,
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
