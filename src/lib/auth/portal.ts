import { headers } from "next/headers";

import { auth, currentUser } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { buildOrgAbility } from "@/lib/casl/build-ability";
import { db } from "@/lib/drizzle";
import { orgAbilities, profiles } from "@/lib/drizzle/schema/schema";
import { AuthError } from "@/lib/errors/errors";
import { resolveOrgFromHost } from "@/lib/org-context";

/**
 * Portal auth: resolves org from hostname, finds profile by clerkUserId + orgId.
 * Does NOT require Clerk org membership — only requires a Clerk user session.
 * Falls back to email matching for the invite path (profile with null clerkUserId).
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
  };
}
