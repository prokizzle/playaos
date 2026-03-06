import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { buildOrgAbility } from "@/lib/casl/build-ability";
import { db } from "@/lib/drizzle";
import { orgAbilities, organizations, profiles } from "@/lib/drizzle/schema/schema";
import { AuthError } from "@/lib/errors/errors";

/**
 * Get authenticated user's Clerk IDs or throw.
 * Lightweight — no DB queries.
 */
export async function requireClerkAuth() {
  const { userId, orgId } = await auth();
  if (!userId) throw new AuthError();
  if (!orgId) throw new AuthError("No organization selected");
  return { clerkUserId: userId, clerkOrgId: orgId };
}

/**
 * Get authenticated user's internal DB IDs.
 * Maps Clerk IDs → org.id + profile.id.
 */
export async function requireOrgContext() {
  const { clerkUserId, clerkOrgId } = await requireClerkAuth();

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.clerkOrgId, clerkOrgId),
  });
  if (!org) throw new AuthError("Organization not found");

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.clerkUserId, clerkUserId),
  });
  if (!profile) throw new AuthError("Profile not found");

  // Load role abilities from DB for this user's role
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
    clerkUserId,
    clerkOrgId,
    role: profile.role,
    email: profile.email,
    ability,
  };
}

/**
 * Get the default organization ID for public/unauthenticated routes.
 * In single-tenant mode, returns the first (and only) org.
 * Throws if no organization exists.
 */
export async function getDefaultOrgId(): Promise<string> {
  const org = await db.query.organizations.findFirst();
  if (!org) throw new Error("No organization found — run seed first");
  return org.id;
}
