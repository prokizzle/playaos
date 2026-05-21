import { headers } from "next/headers";

import { auth, currentUser } from "@clerk/nextjs/server";
import { buildOrgAbility, isPlainFeaturesObject } from "@playa-os/casl";
import { db } from "@playa-os/db/client";
import { orgAbilities, profiles } from "@playa-os/db/schema";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { resolveOrgFromHost } from "@/lib/org-context";

/**
 * Portal auth: resolves org from hostname, finds profile by clerkUserId + orgId.
 * Does NOT require Clerk org membership — only requires a Clerk user session.
 * Falls back to email matching for the invite path (profile with null clerkUserId).
 * Auto-creates an applicant profile for brand-new SSO users with no pre-existing record.
 *
 * Ported from root `src/lib/auth/portal.ts` so apps/portal can authenticate
 * without depending on the root app source tree.
 */
export async function requirePortalAuth() {
  const { userId } = await auth();
  if (!userId) throw new AuthError();

  const headersList = await headers();
  const host = headersList.get("x-org-host");
  if (!host) throw new AuthError("No organization context");

  const org = await resolveOrgFromHost(host);
  if (!org) throw new AuthError("Organization not found");

  let profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.clerkUserId, userId), eq(profiles.orgId, org.id)),
  });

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

    if (profile && !profile.clerkUserId) {
      await db.update(profiles).set({ clerkUserId: userId }).where(eq(profiles.id, profile.id));
      profile = { ...profile, clerkUserId: userId };
    }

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
        profile = await db.query.profiles.findFirst({
          where: and(eq(profiles.clerkUserId, userId), eq(profiles.orgId, org.id)),
        });
        if (!profile) throw new AuthError("Profile creation failed");
      }
    }
  }

  if (!profile) throw new AuthError("Profile not found");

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
    clerkOrgId: "",
    role: profile.role,
    email: profile.email,
    ability,
    features: isPlainFeaturesObject(org.features) ? org.features : null,
  };
}
